-- Migration: Allow photographers to upload a custom profile header background banner
-- Run in Supabase Dashboard -> SQL Editor

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS banner_url TEXT;

NOTIFY pgrst, 'reload schema';
