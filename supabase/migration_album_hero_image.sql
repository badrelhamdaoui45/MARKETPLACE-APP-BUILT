-- Migration: Allow photographers to upload a custom hero banner image per album
-- Run in Supabase Dashboard -> SQL Editor

ALTER TABLE public.albums
ADD COLUMN IF NOT EXISTS hero_image_url TEXT;

NOTIFY pgrst, 'reload schema';
