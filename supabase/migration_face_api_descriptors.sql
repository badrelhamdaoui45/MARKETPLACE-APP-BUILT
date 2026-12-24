-- Migration: Selfie Face Lab (browser-side face-api.js) + feature flag
-- Run in Supabase Dashboard -> SQL Editor on project oefepjgwjtykmgbumbef

-- 1. Add 128-d face descriptor vector column (JSONB works without pgvector)
ALTER TABLE public.photo_faces
ADD COLUMN IF NOT EXISTS descriptor JSONB;

-- 1b. Allow photographers to choose whether detected faces appear on the public album page
ALTER TABLE public.albums
ADD COLUMN IF NOT EXISTS show_faces_public BOOLEAN DEFAULT FALSE;

-- 2. Admin RLS policies for face_clusters & photo_faces
ALTER TABLE public.face_clusters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photo_faces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage all face clusters" ON public.face_clusters;
CREATE POLICY "Admins can manage all face clusters"
ON public.face_clusters FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

DROP POLICY IF EXISTS "Admins can manage all photo faces" ON public.photo_faces;
CREATE POLICY "Admins can manage all photo faces"
ON public.photo_faces FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- 3. Feature flag row in platform_settings (disabled by default until admin activates)
INSERT INTO public.platform_settings (id, value, description)
VALUES ('selfie_face_lab_enabled', 'false', 'Enable Selfie Face Lab for photographers')
ON CONFLICT (id) DO NOTHING;

-- 4. Allow anyone (photographers/runners) to read ONLY this non-secret feature flag
DROP POLICY IF EXISTS "Public can read selfie_face_lab_enabled flag" ON public.platform_settings;
CREATE POLICY "Public can read selfie_face_lab_enabled flag"
ON public.platform_settings FOR SELECT
USING (id = 'selfie_face_lab_enabled');

NOTIFY pgrst, 'reload schema';
