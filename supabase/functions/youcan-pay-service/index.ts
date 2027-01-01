import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const ALLOWED_ORIGINS = [
    "https://www.runcaptures.com",
    "https://runcaptures.com",
    "https://marketplace-app-built.vercel.app",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:5175",
];

function getCorsHeaders(req: Request) {
    const origin = req.headers.get("Origin") || "";
    const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    return {
        "Access-Control-Allow-Origin": allowOrigin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
    };
}

serve(async (req) => {
    const corsHeaders = getCorsHeaders(req);
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        const authHeader = req.headers.get("Authorization");
        if (!authHeader) {
            return new Response(
                JSON.stringify({ error: "Missing Authorization header" }),
                { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
        const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });

        const token = authHeader.replace(/^Bearer\s+/i, "");
        const { data: { user }, error: authError } = await serviceClient.auth.getUser(token);
        if (authError || !user) {
            return new Response(
                JSON.stringify({ error: "Unauthorized: invalid or expired session" }),
                { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Only admins can run YouCan Pay test actions
        const { data: profile } = await serviceClient
            .from("profiles")
            .select("role")
            .eq("id", user.id)
            .single();

        if (profile?.role !== "admin") {
            return new Response(
                JSON.stringify({ error: "Forbidden: Admin access required" }),
                { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const { action, payload = {} } = await req.json();
        const priKey = Deno.env.get("YOUCAN_PRIVATE_KEY")?.trim();
        const pubKey = Deno.env.get("YOUCAN_PUBLIC_KEY")?.trim();

        if (action === "check-config") {
            const isSandboxKey = priKey ? priKey.startsWith("pri_sandbox_") : null;
            return new Response(
                JSON.stringify({
                    configured: Boolean(priKey),
                    hasPublicKey: Boolean(pubKey),
                    keyMode: isSandboxKey === null ? null : (isSandboxKey ? "sandbox" : "live"),
                }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        if (action === "create-test-payment") {
            if (!priKey) {
                return new Response(
                    JSON.stringify({
                        error: "YOUCAN_PRIVATE_KEY is not set in Supabase Edge Function Secrets.",
                    }),
                    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const amountNum = Number(payload.amount);
            if (!Number.isFinite(amountNum) || amountNum <= 0) {
                return new Response(
                    JSON.stringify({ error: "Please enter a valid positive test price." }),
                    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const currency = String(payload.currency || "MAD").toUpperCase();
            // Always route sandbox keys to the sandbox endpoint to avoid "Sandbox key used on live mode"
            const isSandbox = priKey.startsWith("pri_sandbox_") || payload.sandbox !== false;
            const orderId = `TEST-${Date.now()}`;
            const minorAmount = Math.round(amountNum * 100);

            const origin = String(payload.origin || "").replace(/\/+$/, "");
            const successUrl = payload.successUrl || `${origin}/admin?youcan_test=success&order_id=${orderId}&amount=${amountNum}&currency=${currency}`;
            const errorUrl = payload.errorUrl || `${origin}/admin?youcan_test=error&order_id=${orderId}&amount=${amountNum}&currency=${currency}`;

            const tokenizeUrl = isSandbox
                ? "https://youcanpay.com/sandbox/api/tokenize"
                : "https://youcanpay.com/api/tokenize";

            const form = new FormData();
            form.append("pri_key", priKey);
            form.append("amount", String(minorAmount));
            form.append("currency", currency);
            form.append("order_id", orderId);
            form.append("success_url", successUrl);
            form.append("error_url", errorUrl);

            if (payload.customerEmail || user.email) {
                form.append("customer[email]", String(payload.customerEmail || user.email));
            }
            if (payload.customerName) {
                form.append("customer[name]", String(payload.customerName));
            }

            const ycRes = await fetch(tokenizeUrl, {
                method: "POST",
                headers: { Accept: "application/json" },
                body: form,
            });

            const ycText = await ycRes.text();
            let ycData: Record<string, unknown> = {};
            try {
                ycData = JSON.parse(ycText);
            } catch {
                ycData = { raw: ycText };
            }

            if (!ycRes.ok || !ycData.token) {
                return new Response(
                    JSON.stringify({
                        error:
                            (ycData.message as string) ||
                            (ycData.error as string) ||
                            `YouCan Pay tokenize failed (HTTP ${ycRes.status})`,
                        details: ycData,
                    }),
                    { status: ycRes.status >= 400 ? ycRes.status : 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const rawToken = ycData.token as unknown;
            const paymentToken =
                typeof rawToken === "string"
                    ? rawToken
                    : typeof rawToken === "object" && rawToken !== null
                        ? String((rawToken as Record<string, unknown>).id || (rawToken as Record<string, unknown>).token || "")
                        : "";

            if (!paymentToken) {
                return new Response(
                    JSON.stringify({
                        error: "YouCan Pay did not return a valid token string.",
                        details: ycData,
                    }),
                    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const paymentUrl = isSandbox
                ? `https://youcanpay.com/sandbox/payment-form/${paymentToken}`
                : `https://youcanpay.com/payment-form/${paymentToken}`;

            return new Response(
                JSON.stringify({
                    token: paymentToken,
                    paymentUrl,
                    orderId,
                    amount: amountNum,
                    currency,
                    mode: isSandbox ? "sandbox" : "live",
                }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        return new Response(
            JSON.stringify({ error: `Invalid action: ${action}` }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    } catch (error) {
        console.error("youcan-pay-service error:", error);
        return new Response(
            JSON.stringify({ error: (error as Error)?.message || String(error) }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
