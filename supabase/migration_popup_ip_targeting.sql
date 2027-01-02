-- ============================================================================
-- MIGRATION: IP / COUNTRY / CITY TARGETING FOR SITE POPUPS
-- Run in Supabase Dashboard -> SQL Editor (project: oefepjgwjtykmgbumbef)
-- ============================================================================

ALTER TABLE public.popups
    ADD COLUMN IF NOT EXISTS target_countries TEXT[] DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS target_cities TEXT[] DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS target_ips TEXT[] DEFAULT '{}';

NOTIFY pgrst, 'reload schema';
