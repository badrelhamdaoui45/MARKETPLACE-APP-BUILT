-- Migration: Optional manual plan boost / override per photographer by Admin
-- Run in Supabase Dashboard -> SQL Editor

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS custom_upload_limit INTEGER,
ADD COLUMN IF NOT EXISTS custom_commission_percent NUMERIC(5, 2);

NOTIFY pgrst, 'reload schema';
