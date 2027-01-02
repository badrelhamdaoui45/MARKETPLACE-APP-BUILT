export const config = {
    runtime: 'edge',
};

export default function handler(req) {
    const forwardedFor = req.headers.get('x-forwarded-for') || '';
    const ip =
        forwardedFor.split(',')[0].trim() ||
        req.headers.get('x-real-ip') ||
        '';

    const country = (req.headers.get('x-vercel-ip-country') || '').toUpperCase();
    const rawCity = req.headers.get('x-vercel-ip-city') || '';
    let city = rawCity;
    try {
        city = decodeURIComponent(rawCity);
    } catch {
        city = rawCity;
    }

    return new Response(
        JSON.stringify({
            ip,
            country,
            city,
        }),
        {
            status: 200,
            headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            },
        }
    );
}
