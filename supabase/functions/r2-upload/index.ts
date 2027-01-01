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

const encoder = new TextEncoder();

async function sha256Hex(message: string): Promise<string> {
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(message));
    return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

async function hmacSha256(key: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
    const cryptoKey = await crypto.subtle.importKey(
        "raw",
        key,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );
    return await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
}

function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

function encodeRfc3986Path(path: string): string {
    return path
        .split("/")
        .map((segment) =>
            encodeURIComponent(segment).replace(
                /[!'()*]/g,
                (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
            )
        )
        .join("/");
}

async function createPresignedPutUrl({
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    objectKey,
    expiresIn = 300,
}: {
    accountId: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucketName: string;
    objectKey: string;
    expiresIn?: number;
}): Promise<string> {
    const host = `${accountId}.r2.cloudflarestorage.com`;
    const region = "auto";
    const service = "s3";

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ""); // YYYYMMDDTHHMMSSZ
    const dateStamp = amzDate.slice(0, 8); // YYYYMMDD

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const canonicalUri = `/${encodeRfc3986Path(bucketName)}/${encodeRfc3986Path(objectKey)}`;

    const queryParams: [string, string][] = [
        ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
        ["X-Amz-Credential", `${accessKeyId}/${credentialScope}`],
        ["X-Amz-Date", amzDate],
        ["X-Amz-Expires", String(expiresIn)],
        ["X-Amz-SignedHeaders", "host"],
    ];

    queryParams.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalQueryString = queryParams
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join("&");

    const canonicalHeaders = `host:${host}\n`;
    const canonicalRequest = [
        "PUT",
        canonicalUri,
        canonicalQueryString,
        canonicalHeaders,
        "host",
        "UNSIGNED-PAYLOAD",
    ].join("\n");

    const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        credentialScope,
        await sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = await hmacSha256(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
    const kRegion = await hmacSha256(kDate, region);
    const kService = await hmacSha256(kRegion, service);
    const kSigning = await hmacSha256(kService, "aws4_request");
    const signature = toHex(await hmacSha256(kSigning, stringToSign));

    return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

serve(async (req) => {
    const corsHeaders = getCorsHeaders(req);
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        // 1. Verify authenticated user
        const authHeader = req.headers.get("Authorization");
        if (!authHeader) {
            return new Response(
                JSON.stringify({ error: "Missing Authorization header" }),
                { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
        const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
        const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });

        const token = authHeader.replace(/^Bearer\s+/i, "");
        const { data: { user }, error: authError } = await supabaseClient.auth.getUser(token);
        if (authError || !user) {
            return new Response(
                JSON.stringify({ error: "Unauthorized: invalid or expired session" }),
                { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // 2. Validate request body & verify creator/admin role + album ownership
        const { key, contentType } = await req.json();
        if (!key || typeof key !== "string" || key.includes("..") || key.startsWith("/") || key.includes("\\")) {
            return new Response(
                JSON.stringify({ error: "Invalid object key" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const safeContentType = typeof contentType === "string" && contentType.startsWith("image/")
            ? contentType
            : "image/jpeg";

        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
        const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });

        const { data: callerProfile } = await serviceClient
            .from("profiles")
            .select("role")
            .eq("id", user.id)
            .maybeSingle();

        if (!callerProfile || !["creator", "admin"].includes(callerProfile.role)) {
            return new Response(
                JSON.stringify({ error: "Forbidden: Creator or Admin account required to upload photos." }),
                { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Verify ownership for <albumId>/<filename> uploads (admins bypass ownership)
        const keySegments = key.split("/");
        const targetAlbumId = keySegments[0];
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetAlbumId);

        if (callerProfile.role !== "admin" && isUuid) {
            const { data: album } = await serviceClient
                .from("albums")
                .select("photographer_id")
                .eq("id", targetAlbumId)
                .maybeSingle();

            if (!album || album.photographer_id !== user.id) {
                return new Response(
                    JSON.stringify({ error: "Forbidden: You do not own this album." }),
                    { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }
        }

        // 3. Read R2 secrets
        const accountId = Deno.env.get("R2_ACCOUNT_ID")?.trim();
        const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID")?.trim();
        const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY")?.trim();
        const bucketName = Deno.env.get("R2_BUCKET_NAME")?.trim();
        const publicBaseUrl = Deno.env.get("R2_PUBLIC_URL")?.trim().replace(/\/+$/, "");

        if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicBaseUrl) {
            return new Response(
                JSON.stringify({
                    error: "Missing R2 secrets (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL).",
                }),
                { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // 4. Generate presigned PUT URL & public CDN URL
        const uploadUrl = await createPresignedPutUrl({
            accountId,
            accessKeyId,
            secretAccessKey,
            bucketName,
            objectKey: key,
            expiresIn: 300,
        });

        const publicUrl = `${publicBaseUrl}/${encodeRfc3986Path(key)}`;

        return new Response(
            JSON.stringify({
                uploadUrl,
                publicUrl,
                contentType: safeContentType,
            }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    } catch (error) {
        console.error("r2-upload error:", error);
        return new Response(
            JSON.stringify({ error: (error as Error)?.message || String(error) }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
