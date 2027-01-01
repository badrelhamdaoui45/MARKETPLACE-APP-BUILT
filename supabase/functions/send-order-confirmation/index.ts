import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.38.4'

const ALLOWED_ORIGINS = [
    'https://www.runcaptures.com',
    'https://runcaptures.com',
    'https://marketplace-app-built.vercel.app',
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
]

function getCorsHeaders(req: Request) {
    const origin = req.headers.get('Origin') || ''
    const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Vary': 'Origin',
    }
}

interface OrderEmailData {
    orderNumber: string
    dateFormatted: string
    albumTitle: string
    albumCoverUrl: string | null
    photographerName: string
    photographerWhatsapp: string | null
    itemsLabel: string
    paymentMethodLabel: string
    totalFormatted: string
    downloadUrl: string
    buyerName: string
    siteUrl: string
}

function escapeHtml(value: string | null | undefined): string {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

function formatPaymentMethod(method: string | null | undefined): string {
    switch ((method || '').toLowerCase()) {
        case 'stripe':
            return 'Card Payment (Stripe)'
        case 'bank_transfer':
            return 'Bank Transfer (Verified)'
        case 'youcan':
        case 'youcan_pay':
            return 'YouCan Pay'
        case 'free':
            return 'Free Album Claim'
        default:
            return 'Online Payment'
    }
}

function formatCurrency(amount: number, currency: string | null | undefined): string {
    const code = (currency || 'USD').toUpperCase()
    const formatted = Number(amount || 0).toFixed(2)
    if (Number(amount || 0) === 0) return 'FREE'
    if (code === 'USD') return `$${formatted} USD`
    if (code === 'EUR') return `€${formatted} EUR`
    return `${formatted} ${code}`
}

function buildWhatsappUrl(rawNumber: string, orderNumber: string, albumTitle: string): string | null {
    const cleaned = rawNumber.replace(/[^\d]/g, '')
    if (!cleaned) return null
    const message = encodeURIComponent(
        `Hi! I just purchased photos from "${albumTitle}" (Order #${orderNumber}) on RUN CAPTURES and I need a quick hand.`
    )
    return `https://wa.me/${cleaned}?text=${message}`
}

function renderOrderConfirmationHtml(data: OrderEmailData): string {
    const safeOrderNumber = escapeHtml(data.orderNumber)
    const safeDate = escapeHtml(data.dateFormatted)
    const safeAlbumTitle = escapeHtml(data.albumTitle)
    const safePhotographer = escapeHtml(data.photographerName)
    const safeItems = escapeHtml(data.itemsLabel)
    const safePayment = escapeHtml(data.paymentMethodLabel)
    const safeTotal = escapeHtml(data.totalFormatted)
    const safeBuyerName = escapeHtml(data.buyerName)
    const safeDownloadUrl = escapeHtml(data.downloadUrl)
    const safeSiteUrl = escapeHtml(data.siteUrl)

    const coverBlock = data.albumCoverUrl
        ? `
        <tr>
            <td style="padding: 0 32px 24px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border: 1px solid #E2E8F0; border-radius: 6px; overflow: hidden; background-color: #F8FAFC;">
                    <tr>
                        <td width="96" valign="middle" style="padding: 0; font-size: 0; line-height: 0;">
                            <img src="${escapeHtml(data.albumCoverUrl)}" alt="${safeAlbumTitle}" width="96" height="80" style="display: block; width: 96px; height: 80px; object-fit: cover; border: 0;" />
                        </td>
                        <td valign="middle" style="padding: 14px 18px;">
                            <div style="font-family: 'Montserrat', Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #D98C10; margin-bottom: 4px;">
                                Unlocked Album
                            </div>
                            <div style="font-family: 'Montserrat', Arial, sans-serif; font-size: 15px; font-weight: 700; color: #0A162B; line-height: 1.3; margin-bottom: 2px;">
                                ${safeAlbumTitle}
                            </div>
                            <div style="font-family: 'Inter', Arial, sans-serif; font-size: 12px; color: #64748B;">
                                by ${safePhotographer}
                            </div>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>`
        : ''

    const waUrl = data.photographerWhatsapp
        ? buildWhatsappUrl(data.photographerWhatsapp, data.orderNumber, data.albumTitle)
        : null

    const whatsappBlock = waUrl
        ? `
        <tr>
            <td style="padding: 0 32px 28px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 6px;">
                    <tr>
                        <td style="padding: 16px 20px;">
                            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                                <tr>
                                    <td valign="middle" style="padding-right: 12px;">
                                        <div style="font-family: 'Montserrat', Arial, sans-serif; font-size: 13px; font-weight: 700; color: #14532D; margin-bottom: 2px;">
                                            Need help with your download?
                                        </div>
                                        <div style="font-family: 'Inter', Arial, sans-serif; font-size: 12px; color: #166534; line-height: 1.4;">
                                            Message ${safePhotographer} directly on WhatsApp with your order details.
                                        </div>
                                    </td>
                                    <td valign="middle" align="right" width="140">
                                        <a href="${escapeHtml(waUrl)}" target="_blank" style="display: inline-block; background-color: #25D366; color: #FFFFFF; font-family: 'Montserrat', Arial, sans-serif; font-size: 11px; font-weight: 700; text-decoration: none; text-transform: uppercase; letter-spacing: 0.04em; padding: 10px 14px; border-radius: 4px; white-space: nowrap;">
                                            WhatsApp Help
                                        </a>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>`
        : ''

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Order Confirmation #${safeOrderNumber} - RUN CAPTURES</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
    <!-- Preheader text (hidden in email body) -->
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0;">
        Payment confirmed for ${safeAlbumTitle}! Your high-resolution watermark-free photos are ready to download.
    </div>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #F1F5F9; padding: 32px 12px;">
        <tr>
            <td align="center">
                <!-- Main Container -->
                <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width: 100%; max-width: 600px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 6px; overflow: hidden;">
                    
                    <!-- Brand Header -->
                    <tr>
                        <td align="center" style="background-color: #0A162B; padding: 26px 32px; border-bottom: 4px solid #F5A623;">
                            <a href="${safeSiteUrl}" target="_blank" style="text-decoration: none; font-family: 'Montserrat', Arial, sans-serif; font-size: 22px; font-weight: 800; letter-spacing: 0.04em; color: #FFFFFF;">
                                RUN<span style="color: #F5A623;">CAPTURES</span><span style="display: inline-block; width: 7px; height: 7px; background-color: #F5A623; margin-left: 4px; vertical-align: baseline;"></span>
                            </a>
                        </td>
                    </tr>

                    <!-- Status Hero -->
                    <tr>
                        <td align="center" style="padding: 36px 32px 24px 32px;">
                            <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-bottom: 16px;">
                                <tr>
                                    <td style="background-color: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 999px; padding: 6px 14px; font-family: 'Montserrat', Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #065F46;">
                                        &#10003; Payment Confirmed
                                    </td>
                                </tr>
                            </table>
                            <h1 style="margin: 0 0 10px 0; font-family: 'Montserrat', Arial, sans-serif; font-size: 26px; font-weight: 800; color: #0A162B; line-height: 1.2;">
                                Your Photos Are Ready!
                            </h1>
                            <p style="margin: 0; font-family: 'Inter', Arial, sans-serif; font-size: 15px; line-height: 1.55; color: #475569; max-width: 460px;">
                                Hi ${safeBuyerName}, thank you for your order. Your watermark-free, high-resolution race photos are now unlocked and ready to download.
                            </p>
                        </td>
                    </tr>

                    <!-- Primary CTA Button -->
                    <tr>
                        <td align="center" style="padding: 0 32px 28px 32px;">
                            <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                                <tr>
                                    <td align="center" bgcolor="#F5A623" style="border-radius: 4px;">
                                        <a href="${safeDownloadUrl}" target="_blank" style="display: inline-block; padding: 15px 34px; font-family: 'Montserrat', Arial, sans-serif; font-size: 13px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: #0A162B; text-decoration: none; border-radius: 4px;">
                                            Download HD Photos &rarr;
                                        </a>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    ${coverBlock}

                    <!-- Order Summary Card -->
                    <tr>
                        <td style="padding: 0 32px 24px 32px;">
                            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border: 1px solid #E2E8F0; border-radius: 6px; overflow: hidden;">
                                <tr>
                                    <td colspan="2" style="background-color: #F8FAFC; padding: 12px 20px; border-bottom: 1px solid #E2E8F0; font-family: 'Montserrat', Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0A162B;">
                                        Order Summary
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #64748B;">
                                        Order Number
                                    </td>
                                    <td align="right" style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Montserrat', Arial, sans-serif; font-size: 13px; font-weight: 700; color: #0A162B;">
                                        #${safeOrderNumber}
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #64748B;">
                                        Date
                                    </td>
                                    <td align="right" style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #1E293B;">
                                        ${safeDate}
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #64748B;">
                                        Album
                                    </td>
                                    <td align="right" style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; font-weight: 600; color: #1E293B;">
                                        ${safeAlbumTitle}
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #64748B;">
                                        Photographer
                                    </td>
                                    <td align="right" style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #1E293B;">
                                        ${safePhotographer}
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #64748B;">
                                        Access
                                    </td>
                                    <td align="right" style="padding: 12px 20px; border-bottom: 1px solid #F1F5F9; font-family: 'Inter', Arial, sans-serif; font-size: 13px; font-weight: 600; color: #1E293B;">
                                        ${safeItems}
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 20px; border-bottom: 1px solid #E2E8F0; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #64748B;">
                                        Payment Method
                                    </td>
                                    <td align="right" style="padding: 12px 20px; border-bottom: 1px solid #E2E8F0; font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #1E293B;">
                                        ${safePayment}
                                    </td>
                                </tr>
                                <tr style="background-color: #0A162B;">
                                    <td style="padding: 14px 20px; font-family: 'Montserrat', Arial, sans-serif; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #FFFFFF;">
                                        Total Paid
                                    </td>
                                    <td align="right" style="padding: 14px 20px; font-family: 'Montserrat', Arial, sans-serif; font-size: 16px; font-weight: 800; color: #F5A623;">
                                        ${safeTotal}
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- How to Download Steps -->
                    <tr>
                        <td style="padding: 0 32px 24px 32px;">
                            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 18px 20px;">
                                <tr>
                                    <td style="padding: 16px 20px;">
                                        <div style="font-family: 'Montserrat', Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0A162B; margin-bottom: 10px;">
                                            Quick Access Guide
                                        </div>
                                        <div style="font-family: 'Inter', Arial, sans-serif; font-size: 13px; color: #475569; line-height: 1.7;">
                                            <strong style="color: #0A162B;">1.</strong> Click <strong>Download HD Photos</strong> above to open your private gallery.<br />
                                            <strong style="color: #0A162B;">2.</strong> Save each original, watermark-free image directly to your device.<br />
                                            <strong style="color: #0A162B;">3.</strong> You can return anytime under <strong>My Purchases</strong> using this order number.
                                        </div>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    ${whatsappBlock}

                    <!-- Fallback Link -->
                    <tr>
                        <td align="center" style="padding: 0 32px 28px 32px;">
                            <p style="margin: 0; font-family: 'Inter', Arial, sans-serif; font-size: 11px; color: #94A3B8; line-height: 1.5; word-break: break-all;">
                                Button not working? Copy and paste this link into your browser:<br />
                                <a href="${safeDownloadUrl}" target="_blank" style="color: #D98C10; text-decoration: underline;">${safeDownloadUrl}</a>
                            </p>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td align="center" style="background-color: #0A162B; padding: 24px 32px; border-top: 1px solid #1E293B;">
                            <div style="font-family: 'Montserrat', Arial, sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0.05em; color: #FFFFFF; margin-bottom: 6px;">
                                RUN<span style="color: #F5A623;">CAPTURES</span>
                            </div>
                            <div style="font-family: 'Inter', Arial, sans-serif; font-size: 11px; color: #94A3B8; line-height: 1.6;">
                                Sports Event Photography Marketplace<br />
                                Keep this email as your official payment receipt.<br />
                                &copy; ${new Date().getFullYear()} RunCaptures. All rights reserved.
                            </div>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`
}

function renderOrderConfirmationText(data: OrderEmailData): string {
    return [
        `RUN CAPTURES - Payment Confirmed!`,
        ``,
        `Hi ${data.buyerName},`,
        `Thank you for your order. Your watermark-free, high-resolution race photos are unlocked and ready to download.`,
        ``,
        `DOWNLOAD YOUR PHOTOS:`,
        data.downloadUrl,
        ``,
        `ORDER SUMMARY`,
        `Order Number: #${data.orderNumber}`,
        `Date: ${data.dateFormatted}`,
        `Album: ${data.albumTitle}`,
        `Photographer: ${data.photographerName}`,
        `Access: ${data.itemsLabel}`,
        `Payment Method: ${data.paymentMethodLabel}`,
        `Total Paid: ${data.totalFormatted}`,
        ``,
        `Keep this email as your payment receipt.`,
        `© ${new Date().getFullYear()} RunCaptures - ${data.siteUrl}`,
    ].join('\n')
}

serve(async (req) => {
    const corsHeaders = getCorsHeaders(req)
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    try {
        const { transactionId, testEmail } = await req.json()

        const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
        const RESEND_FROM_EMAIL = Deno.env.get('RESEND_FROM_EMAIL') || 'RUN CAPTURES <onboarding@resend.dev>'
        const SITE_URL = (Deno.env.get('SITE_URL') || 'https://www.runcaptures.com').replace(/\/$/, '')

        if (!RESEND_API_KEY) {
            return new Response(
                JSON.stringify({ error: 'RESEND_API_KEY is not set in Supabase Secrets' }),
                { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        const supabaseAdmin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        )

        // Optional admin-only preview/test mode
        if (testEmail && !transactionId) {
            const authHeader = req.headers.get('Authorization')
            if (!authHeader) {
                return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                    status: 401,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }
            const supabaseUser = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_ANON_KEY') ?? '',
                { global: { headers: { Authorization: authHeader } } }
            )
            const { data: { user } } = await supabaseUser.auth.getUser()
            if (!user) {
                return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                    status: 401,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }
            const { data: callerProfile } = await supabaseAdmin
                .from('profiles')
                .select('role')
                .eq('id', user.id)
                .maybeSingle()

            if (callerProfile?.role !== 'admin') {
                return new Response(JSON.stringify({ error: 'Forbidden: Admin only for test emails' }), {
                    status: 403,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }

            const sampleData: OrderEmailData = {
                orderNumber: 'RC-2026-TEST01',
                dateFormatted: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
                albumTitle: 'Rabat Half Marathon 2026',
                albumCoverUrl: null,
                photographerName: 'RunCaptures Studio',
                photographerWhatsapp: '+212600000000',
                itemsLabel: '5 Selected Photos (HD)',
                paymentMethodLabel: 'Card Payment (Stripe)',
                totalFormatted: '150.00 MAD',
                downloadUrl: `${SITE_URL}/my-purchases`,
                buyerName: 'Runner',
                siteUrl: SITE_URL,
            }

            const resendRes = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${RESEND_API_KEY}`,
                    'Content-Type': 'application/json',
                    'User-Agent': 'RunCaptures/1.0',
                },
                body: JSON.stringify({
                    from: RESEND_FROM_EMAIL,
                    to: [testEmail],
                    subject: `[TEST] Your RUN CAPTURES photos are ready! (#${sampleData.orderNumber})`,
                    html: renderOrderConfirmationHtml(sampleData),
                    text: renderOrderConfirmationText(sampleData),
                }),
            })

            const resendData = await resendRes.json().catch(() => ({}))
            if (!resendRes.ok) {
                return new Response(
                    JSON.stringify({ success: false, error: resendData.message || `Resend HTTP ${resendRes.status}` }),
                    { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
                )
            }

            return new Response(
                JSON.stringify({ success: true, id: resendData.id, sentTo: testEmail }),
                { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        if (!transactionId) {
            return new Response(
                JSON.stringify({ error: 'transactionId is required' }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        // Fetch transaction from DB using service role (never trust client-supplied prices/emails)
        const { data: tx, error: txError } = await supabaseAdmin
            .from('transactions')
            .select('id, order_number, buyer_id, buyer_email, photographer_id, album_id, amount, currency, payment_method, stripe_payment_intent_id, status, unlocked_photo_ids, created_at')
            .eq('id', transactionId)
            .maybeSingle()

        if (txError || !tx) {
            return new Response(
                JSON.stringify({ error: txError?.message || 'Transaction not found' }),
                { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        if (tx.status !== 'paid') {
            return new Response(
                JSON.stringify({ error: `Transaction is not paid yet (status: ${tx.status})` }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        // Fetch album, photographer, and buyer details in parallel
        const [albumRes, photographerRes, buyerRes] = await Promise.all([
            tx.album_id
                ? supabaseAdmin
                    .from('albums')
                    .select('id, title, cover_image_url, hero_image_url')
                    .eq('id', tx.album_id)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
            tx.photographer_id
                ? supabaseAdmin
                    .from('profiles')
                    .select('full_name, email, whatsapp')
                    .eq('id', tx.photographer_id)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
            tx.buyer_id
                ? supabaseAdmin
                    .from('profiles')
                    .select('full_name, email')
                    .eq('id', tx.buyer_id)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
        ])

        const recipientEmail = testEmail || tx.buyer_email || buyerRes.data?.email
        if (!recipientEmail) {
            return new Response(
                JSON.stringify({ error: 'No buyer email found for this transaction' }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        const photoCount = Array.isArray(tx.unlocked_photo_ids) ? tx.unlocked_photo_ids.length : 0
        const itemsLabel = photoCount > 0
            ? `${photoCount} Selected Photo${photoCount === 1 ? '' : 's'} (HD)`
            : 'Full Album Access (HD)'

        const downloadPath = tx.album_id
            ? `/my-purchases/${tx.album_id}${tx.stripe_payment_intent_id ? `?session_id=${encodeURIComponent(tx.stripe_payment_intent_id)}` : ''}`
            : `/my-purchases${tx.stripe_payment_intent_id ? `?session_id=${encodeURIComponent(tx.stripe_payment_intent_id)}` : ''}`

        const emailData: OrderEmailData = {
            orderNumber: tx.order_number || tx.id.slice(0, 8).toUpperCase(),
            dateFormatted: new Date(tx.created_at || Date.now()).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
            }),
            albumTitle: albumRes.data?.title || 'Race Photo Album',
            albumCoverUrl: albumRes.data?.cover_image_url || albumRes.data?.hero_image_url || null,
            photographerName: photographerRes.data?.full_name || 'RunCaptures Photographer',
            photographerWhatsapp: photographerRes.data?.whatsapp || null,
            itemsLabel,
            paymentMethodLabel: formatPaymentMethod(tx.payment_method),
            totalFormatted: formatCurrency(tx.amount, tx.currency),
            downloadUrl: `${SITE_URL}${downloadPath}`,
            buyerName: buyerRes.data?.full_name || 'Runner',
            siteUrl: SITE_URL,
        }

        const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${RESEND_API_KEY}`,
                'Content-Type': 'application/json',
                'User-Agent': 'RunCaptures/1.0',
            },
            body: JSON.stringify({
                from: RESEND_FROM_EMAIL,
                to: [recipientEmail],
                subject: `Your photos are ready! Order #${emailData.orderNumber} — ${emailData.albumTitle}`,
                html: renderOrderConfirmationHtml(emailData),
                text: renderOrderConfirmationText(emailData),
            }),
        })

        const resendData = await resendRes.json().catch(() => ({}))
        if (!resendRes.ok) {
            console.error('Resend send error:', resendRes.status, resendData)
            return new Response(
                JSON.stringify({
                    success: false,
                    error: resendData.message || `Failed to send email (HTTP ${resendRes.status})`
                }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
        }

        return new Response(
            JSON.stringify({ success: true, id: resendData.id, sentTo: recipientEmail }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
    } catch (error) {
        console.error('send-order-confirmation error:', error)
        return new Response(
            JSON.stringify({ error: error.message || 'Internal server error' }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
    }
})
