const GEO_CACHE_KEY = 'rc_visitor_geo_v1';

/**
 * Fetches visitor IP, country code, and city from our Vercel Edge Function (/api/geo).
 * Caches result in sessionStorage for instant subsequent popup checks.
 */
export async function getVisitorGeo() {
    try {
        const cached = sessionStorage.getItem(GEO_CACHE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (parsed?.country) return parsed;
        }
    } catch {
        // Ignore storage errors
    }

    let normalized = { ip: '', country: '', city: '' };

    // 1. Primary: Vercel Edge Function (/api/geo) — works with zero external limits in production
    try {
        const res = await fetch('/api/geo', { cache: 'no-store' });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
            const data = await res.json();
            normalized = {
                ip: String(data?.ip || '').trim(),
                country: String(data?.country || '').trim().toUpperCase(),
                city: String(data?.city || '').trim(),
            };
        }
    } catch {
        // Will try fallback below
    }

    // 2. Fallback (e.g. local Vite dev where /api/geo isn't running)
    if (!normalized.country) {
        try {
            const res = await fetch('https://ipapi.co/json/', { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                normalized = {
                    ip: String(data?.ip || '').trim(),
                    country: String(data?.country_code || '').trim().toUpperCase(),
                    city: String(data?.city || '').trim(),
                };
            }
        } catch {
            // Keep empty fallback
        }
    }

    if (normalized.country) {
        try {
            sessionStorage.setItem(GEO_CACHE_KEY, JSON.stringify(normalized));
        } catch {
            // Ignore storage errors
        }
    }

    return normalized;
}

/**
 * Returns true if a popup matches the visitor's geo/IP rules.
 * Empty targeting arrays mean "show to everyone".
 */
export function matchesPopupTargeting(popup, geo) {
    const countries = Array.isArray(popup?.target_countries)
        ? popup.target_countries.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
        : [];
    const cities = Array.isArray(popup?.target_cities)
        ? popup.target_cities.map((c) => String(c).trim().toLowerCase()).filter(Boolean)
        : [];
    const ips = Array.isArray(popup?.target_ips)
        ? popup.target_ips.map((i) => String(i).trim()).filter(Boolean)
        : [];

    const hasRules = countries.length > 0 || cities.length > 0 || ips.length > 0;
    if (!hasRules) return true;

    const visitorCountry = String(geo?.country || '').trim().toUpperCase();
    const visitorCity = String(geo?.city || '').trim().toLowerCase();
    const visitorIp = String(geo?.ip || '').trim();

    if (countries.length > 0 && (!visitorCountry || !countries.includes(visitorCountry))) {
        return false;
    }

    if (cities.length > 0 && (!visitorCity || !cities.includes(visitorCity))) {
        return false;
    }

    if (ips.length > 0 && (!visitorIp || !ips.includes(visitorIp))) {
        return false;
    }

    return true;
}

export function parseCsvList(input, { uppercase = false } = {}) {
    if (!input) return [];
    return String(input)
        .split(',')
        .map((item) => {
            const trimmed = item.trim();
            return uppercase ? trimmed.toUpperCase() : trimmed;
        })
        .filter(Boolean);
}
