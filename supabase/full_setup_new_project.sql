-- ============================================================================
-- FULL DATABASE & STORAGE SETUP FOR A BRAND-NEW SUPABASE PROJECT
-- Consolidated & cleaned from supabase/*.sql + live app table requirements.
-- Run this ONCE in the Supabase Dashboard -> SQL Editor on a fresh project.
-- ============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_net";

-- 2. ENUMS
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
        CREATE TYPE public.user_role AS ENUM ('admin', 'photographer', 'runner');
    END IF;
END $$;

-- 3. SUBSCRIPTION PLANS (must exist before profiles.plan_id FK)
CREATE TABLE IF NOT EXISTS public.pricing_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    price NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    upload_limit INTEGER NOT NULL DEFAULT 100,
    commission_percent NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

INSERT INTO public.pricing_plans (id, name, price, upload_limit, commission_percent) VALUES
    ('00000000-0000-0000-0000-000000000001', 'Free', 0.00, 100, 15.00),
    ('00000000-0000-0000-0000-000000000002', 'Starter', 19.00, 1000, 10.00),
    ('00000000-0000-0000-0000-000000000003', 'Premium', 49.00, 50000, 5.00)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    price = EXCLUDED.price,
    upload_limit = EXCLUDED.upload_limit,
    commission_percent = EXCLUDED.commission_percent;

-- 4. PROFILES (public-facing user data)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID REFERENCES auth.users ON DELETE CASCADE NOT NULL PRIMARY KEY,
    email TEXT,
    phone TEXT,
    full_name TEXT,
    role public.user_role DEFAULT 'runner'::public.user_role,
    country TEXT,
    provider_type TEXT,
    logo_url TEXT,
    banner_url TEXT,
    whatsapp TEXT,
    website TEXT,
    bio TEXT,
    watermark_text TEXT DEFAULT '© RUN CAPTURE',
    currency TEXT DEFAULT 'USD',
    language TEXT DEFAULT 'en',
    plan_id UUID REFERENCES public.pricing_plans(id) DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. PHOTOGRAPHER PRIVATE DATA (sensitive Stripe & bank info)
CREATE TABLE IF NOT EXISTS public.photographer_private_data (
    id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    stripe_account_id TEXT,
    stripe_enabled BOOLEAN DEFAULT true,
    bank_details TEXT,
    bank_transfer_enabled BOOLEAN DEFAULT false,
    bank_name TEXT,
    account_holder TEXT,
    bank_code TEXT,
    account_number TEXT,
    rib TEXT,
    bank_accounts JSONB DEFAULT '[]'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 6. PRICING PACKAGES
CREATE TABLE IF NOT EXISTS public.pricing_packages (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    photographer_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    package_type TEXT CHECK (package_type IN ('digital', 'physical')) DEFAULT 'digital',
    tiers JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 7. ALBUMS
CREATE TABLE IF NOT EXISTS public.albums (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    photographer_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    cover_image_url TEXT,
    hero_image_url TEXT,
    price NUMERIC(10, 2) DEFAULT 0,
    is_free BOOLEAN DEFAULT FALSE,
    slug TEXT,
    is_published BOOLEAN DEFAULT false,
    show_faces_public BOOLEAN DEFAULT false,
    pricing_package_id UUID REFERENCES public.pricing_packages(id),
    pricing_package_ids UUID[] DEFAULT '{}',
    pre_inscription_enabled BOOLEAN DEFAULT FALSE,
    pre_inscription_title TEXT,
    pre_inscription_description TEXT,
    pre_inscription_cover_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_albums_is_free ON public.albums(is_free);

-- 8. PHOTOS
CREATE TABLE IF NOT EXISTS public.photos (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    album_id UUID REFERENCES public.albums(id) ON DELETE CASCADE NOT NULL,
    title TEXT,
    watermarked_url TEXT NOT NULL,
    original_url TEXT,
    bib_numbers TEXT[] DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS photos_bib_numbers_idx ON public.photos USING GIN(bib_numbers);

-- 9. AI FACE CLUSTERING TABLES
CREATE TABLE IF NOT EXISTS public.face_clusters (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    album_id UUID REFERENCES public.albums(id) ON DELETE CASCADE NOT NULL,
    photographer_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    label TEXT,
    photo_count INTEGER DEFAULT 0,
    thumbnail_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.photo_faces (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    photo_id UUID REFERENCES public.photos(id) ON DELETE CASCADE NOT NULL,
    face_cluster_id UUID REFERENCES public.face_clusters(id) ON DELETE CASCADE NOT NULL,
    bounding_box JSONB,
    confidence NUMERIC DEFAULT 1.0 NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 10. TRANSACTIONS
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    order_number TEXT,
    buyer_id UUID REFERENCES public.profiles(id),
    buyer_email TEXT,
    photographer_id UUID REFERENCES public.profiles(id) NOT NULL,
    album_id UUID REFERENCES public.albums(id),
    amount NUMERIC(10, 2) NOT NULL,
    commission_amount NUMERIC(10, 2) NOT NULL,
    currency TEXT DEFAULT 'USD',
    payment_method TEXT DEFAULT 'stripe',
    stripe_payment_intent_id TEXT,
    status TEXT DEFAULT 'pending',
    unlocked_photo_ids UUID[] DEFAULT NULL,
    payment_proof_url TEXT,
    photographer_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_order_number ON public.transactions(order_number);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON public.transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_payment_method ON public.transactions(payment_method);

-- 11. WITHDRAWALS
CREATE TABLE IF NOT EXISTS public.withdrawals (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    photographer_id UUID REFERENCES public.profiles(id) NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    stripe_payout_id TEXT,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'canceled')),
    failure_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_withdrawals_photographer_id ON public.withdrawals(photographer_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON public.withdrawals(status);

-- 12. POPUPS
CREATE TABLE IF NOT EXISTS public.popups (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    image_url TEXT,
    button_text TEXT DEFAULT 'View Details',
    button_link TEXT,
    is_active BOOLEAN DEFAULT true,
    display_delay INTEGER DEFAULT 2000,
    album_id UUID REFERENCES public.albums(id) ON DELETE CASCADE,
    photographer_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    type TEXT DEFAULT 'announcement',
    coupon_code TEXT,
    show_once BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT unique_album_popup UNIQUE (album_id)
);

-- 13. PRE-INSCRIPTIONS (Leads)
CREATE TABLE IF NOT EXISTS public.pre_inscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    album_id UUID REFERENCES public.albums(id) ON DELETE CASCADE,
    email TEXT,
    phone TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 14. BLOG POSTS
CREATE TABLE IF NOT EXISTS public.blog_posts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    excerpt TEXT,
    slug TEXT UNIQUE NOT NULL,
    video_url TEXT,
    featured_image TEXT,
    meta_title TEXT,
    meta_description TEXT,
    is_published BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 15. PLATFORM SETTINGS (internal secrets / config)
CREATE TABLE IF NOT EXISTS public.platform_settings (
    id TEXT PRIMARY KEY,
    value TEXT,
    description TEXT,
    is_encrypted BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ============================================================================
-- FUNCTIONS & TRIGGERS
-- ============================================================================

-- Updated_at helper for blog_posts
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS update_blog_posts_updated_at ON public.blog_posts;
CREATE TRIGGER update_blog_posts_updated_at
    BEFORE UPDATE ON public.blog_posts
    FOR EACH ROW EXECUTE PROCEDURE public.update_updated_at_column();

-- Auto-create profile when a user signs up (prevents role escalation to 'admin')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    raw_role TEXT;
    assigned_role public.user_role;
BEGIN
    raw_role := new.raw_user_meta_data->>'role';

    IF raw_role = 'photographer' THEN
        assigned_role := 'photographer'::public.user_role;
    ELSE
        assigned_role := 'runner'::public.user_role;
    END IF;

    INSERT INTO public.profiles (
        id,
        email,
        phone,
        full_name,
        role,
        country,
        provider_type,
        logo_url
    )
    VALUES (
        new.id,
        new.email,
        new.phone,
        new.raw_user_meta_data->>'full_name',
        assigned_role,
        new.raw_user_meta_data->>'country',
        new.raw_user_meta_data->>'provider_type',
        new.raw_user_meta_data->>'logo_url'
    );

    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Resend.com sync trigger on new profile
CREATE OR REPLACE FUNCTION public.sync_profile_to_resend()
RETURNS TRIGGER AS $$
DECLARE
    internal_secret TEXT := (SELECT value FROM public.platform_settings WHERE id = 'internal_sync_secret' LIMIT 1);
    resend_url TEXT := 'https://' || (SELECT split_part(current_setting('request.header.host', true), '.', 1)) || '.supabase.co/functions/v1/sync-to-resend';
BEGIN
    IF new.email IS NOT NULL AND new.email <> '' AND internal_secret IS NOT NULL THEN
        PERFORM net.http_post(
            url := resend_url,
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'X-Internal-Secret', internal_secret
            ),
            body := jsonb_build_object(
                'action', 'sync-contact',
                'payload', jsonb_build_object(
                    'email', new.email,
                    'firstName', split_part(new.full_name, ' ', 1),
                    'lastName', substr(new.full_name, length(split_part(new.full_name, ' ', 1)) + 2),
                    'userGroup', new.role,
                    'userId', new.id
                )
            )
        );
    END IF;
    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_profile_created_sync_resend ON public.profiles;
CREATE TRIGGER on_profile_created_sync_resend
    AFTER INSERT ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.sync_profile_to_resend();

-- Resend.com sync trigger on album pre-inscription lead
CREATE OR REPLACE FUNCTION public.sync_pre_inscription_to_resend()
RETURNS TRIGGER AS $$
DECLARE
    internal_secret TEXT := (SELECT value FROM public.platform_settings WHERE id = 'internal_sync_secret' LIMIT 1);
    resend_url TEXT := 'https://' || (SELECT split_part(current_setting('request.header.host', true), '.', 1)) || '.supabase.co/functions/v1/sync-to-resend';
    album_title TEXT := '';
BEGIN
    SELECT title INTO album_title FROM public.albums WHERE id = NEW.album_id;

    IF NEW.email IS NOT NULL AND NEW.email <> '' AND internal_secret IS NOT NULL THEN
        PERFORM net.http_post(
            url := resend_url,
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'X-Internal-Secret', internal_secret
            ),
            body := jsonb_build_object(
                'action', 'sync-contact',
                'payload', jsonb_build_object(
                    'email', NEW.email,
                    'firstName', COALESCE(split_part(NEW.email, '@', 1), 'Subscriber'),
                    'lastName', 'Lead',
                    'userGroup', 'runner_subscriber',
                    'userId', COALESCE(album_title, 'Unknown Album')
                )
            )
        );
    END IF;
    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_pre_inscription_created_sync_resend ON public.pre_inscriptions;
CREATE TRIGGER on_pre_inscription_created_sync_resend
    AFTER INSERT ON public.pre_inscriptions
    FOR EACH ROW EXECUTE FUNCTION public.sync_pre_inscription_to_resend();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

-- pricing_plans
ALTER TABLE public.pricing_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow public read access to plans" ON public.pricing_plans FOR SELECT USING (true);
CREATE POLICY "Allow admin write access to plans" ON public.pricing_plans FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public profiles are viewable by everyone" ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Users can insert their own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Admins can update all profiles" ON public.profiles FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- photographer_private_data
ALTER TABLE public.photographer_private_data ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Private data owner access" ON public.photographer_private_data FOR ALL USING (auth.uid() = id);
CREATE POLICY "Admin view private data" ON public.photographer_private_data FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- pricing_packages
ALTER TABLE public.pricing_packages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Pricing packages are viewable by everyone" ON public.pricing_packages FOR SELECT USING (true);
CREATE POLICY "Photographers can insert own packages" ON public.pricing_packages FOR INSERT WITH CHECK (auth.uid() = photographer_id);
CREATE POLICY "Photographers can update own packages" ON public.pricing_packages FOR UPDATE USING (auth.uid() = photographer_id);
CREATE POLICY "Photographers can delete own packages" ON public.pricing_packages FOR DELETE USING (auth.uid() = photographer_id);

-- albums
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Published albums are viewable by everyone" ON public.albums FOR SELECT USING (is_published = true);
CREATE POLICY "Photographers can see their own albums" ON public.albums FOR SELECT USING (auth.uid() = photographer_id);
CREATE POLICY "Admins can view all albums" ON public.albums FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);
CREATE POLICY "Photographers can insert their own albums" ON public.albums FOR INSERT WITH CHECK (auth.uid() = photographer_id);
CREATE POLICY "Photographers can update their own albums" ON public.albums FOR UPDATE USING (auth.uid() = photographer_id);
CREATE POLICY "Photographers can delete their own albums" ON public.albums FOR DELETE USING (auth.uid() = photographer_id);

-- photos
ALTER TABLE public.photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Watermarked photos are viewable by everyone" ON public.photos FOR SELECT USING (true);
CREATE POLICY "Photographers can insert photos" ON public.photos FOR INSERT WITH CHECK (
    auth.role() = 'authenticated'
    AND EXISTS (SELECT 1 FROM public.albums WHERE id = album_id AND photographer_id = auth.uid())
);
CREATE POLICY "Photographers can update own photos" ON public.photos FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.albums WHERE id = album_id AND photographer_id = auth.uid())
);
CREATE POLICY "Photographers can delete own photos" ON public.photos FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.albums WHERE id = album_id AND photographer_id = auth.uid())
);

-- face_clusters
ALTER TABLE public.face_clusters ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Face clusters are viewable by everyone" ON public.face_clusters FOR SELECT USING (true);
CREATE POLICY "Photographers can manage own face clusters" ON public.face_clusters FOR ALL USING (auth.uid() = photographer_id);

-- photo_faces
ALTER TABLE public.photo_faces ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Photo faces are viewable by everyone" ON public.photo_faces FOR SELECT USING (true);
CREATE POLICY "Photographers can manage own photo faces" ON public.photo_faces FOR ALL USING (
    EXISTS (SELECT 1 FROM public.face_clusters WHERE id = face_cluster_id AND photographer_id = auth.uid())
);

-- transactions
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow transaction insertion for everyone" ON public.transactions FOR INSERT WITH CHECK (true);
CREATE POLICY "View transactions by owner or session" ON public.transactions FOR SELECT USING (
    auth.uid() = buyer_id
    OR auth.uid() = photographer_id
    OR stripe_payment_intent_id IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);
CREATE POLICY "Users can update their own payment proof" ON public.transactions FOR UPDATE
    USING (auth.uid() = buyer_id)
    WITH CHECK (auth.uid() = buyer_id);
CREATE POLICY "Photographers can update their own received transactions" ON public.transactions FOR UPDATE
    USING (auth.uid() = photographer_id);

-- withdrawals
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Photographers can view their own withdrawals" ON public.withdrawals FOR SELECT USING (auth.uid() = photographer_id);
CREATE POLICY "Photographers can create withdrawal requests" ON public.withdrawals FOR INSERT WITH CHECK (auth.uid() = photographer_id);
CREATE POLICY "Photographers can update their own withdrawals" ON public.withdrawals FOR UPDATE USING (auth.uid() = photographer_id);
CREATE POLICY "Admins can view all withdrawals" ON public.withdrawals FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);
CREATE POLICY "Admins can update any withdrawal" ON public.withdrawals FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- popups
ALTER TABLE public.popups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Popups are viewable by everyone" ON public.popups FOR SELECT USING (is_active = true);
CREATE POLICY "Photographers can manage their own popups" ON public.popups FOR ALL USING (
    photographer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- pre_inscriptions
ALTER TABLE public.pre_inscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can insert pre-inscriptions" ON public.pre_inscriptions FOR INSERT WITH CHECK (true);
CREATE POLICY "Photographers can view their album inscriptions" ON public.pre_inscriptions FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.albums WHERE id = public.pre_inscriptions.album_id AND photographer_id = auth.uid())
);

-- blog_posts
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow public read for published posts" ON public.blog_posts FOR SELECT USING (is_published = true);
CREATE POLICY "Admins can manage blog posts" ON public.blog_posts FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- platform_settings
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins only access settings" ON public.platform_settings FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- ============================================================================
-- STORAGE BUCKETS & POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public) VALUES ('public-photos', 'public-photos', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('original-photos', 'original-photos', false) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('payment-proofs', 'payment-proofs', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('bank-logos', 'bank-logos', true) ON CONFLICT (id) DO NOTHING;

-- public-photos
CREATE POLICY "Public Photos View" ON storage.objects FOR SELECT USING (bucket_id = 'public-photos');
CREATE POLICY "Public Photos Upload" ON storage.objects FOR INSERT WITH CHECK (
    bucket_id = 'public-photos'
    AND auth.role() = 'authenticated'
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('photographer', 'admin'))
);
CREATE POLICY "Public Photos Delete" ON storage.objects FOR DELETE USING (
    bucket_id = 'public-photos' AND auth.uid() = owner
);

-- original-photos (private)
CREATE POLICY "Original Photos Upload" ON storage.objects FOR INSERT WITH CHECK (
    bucket_id = 'original-photos'
    AND auth.role() = 'authenticated'
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('photographer', 'admin'))
);
CREATE POLICY "Original Photos Owner and Admin View" ON storage.objects FOR SELECT USING (
    bucket_id = 'original-photos'
    AND (
        auth.uid() = owner
        OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    )
);
CREATE POLICY "Buyers can download purchased originals" ON storage.objects FOR SELECT TO authenticated USING (
    bucket_id = 'original-photos'
    AND EXISTS (
        SELECT 1 FROM public.transactions
        WHERE transactions.buyer_id = auth.uid()
        AND transactions.status = 'paid'
        AND transactions.album_id::text = split_part(name, '/', 1)
    )
);

-- payment-proofs
CREATE POLICY "payment_proof_select" ON storage.objects FOR SELECT TO public USING (bucket_id = 'payment-proofs');
CREATE POLICY "payment_proof_insert" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'payment-proofs');

-- bank-logos
CREATE POLICY "Public Access to Bank Logos" ON storage.objects FOR SELECT USING (bucket_id = 'bank-logos');
CREATE POLICY "Photographers can upload bank logos" ON storage.objects FOR INSERT WITH CHECK (
    bucket_id = 'bank-logos' AND auth.role() = 'authenticated'
);
CREATE POLICY "Photographers can update own bank logos" ON storage.objects FOR UPDATE USING (
    bucket_id = 'bank-logos' AND auth.uid() = owner
);
CREATE POLICY "Photographers can delete own bank logos" ON storage.objects FOR DELETE USING (
    bucket_id = 'bank-logos' AND auth.uid() = owner
);

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
