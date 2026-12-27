-- ============================================================================
-- MIGRATION: RENAME ROLES ('photographer' -> 'creator', 'runner' -> 'athlete')
-- Run this in Supabase Dashboard -> SQL Editor (project: oefepjgwjtykmgbumbef)
-- ============================================================================
-- IMPORTANT: Run this AFTER deploying the updated frontend code (which supports
-- both old and new role names so there is zero downtime).
-- ============================================================================

-- 1. Safely rename enum values in public.user_role (idempotent)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname = 'user_role'
          AND e.enumlabel = 'photographer'
    ) THEN
        ALTER TYPE public.user_role RENAME VALUE 'photographer' TO 'creator';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname = 'user_role'
          AND e.enumlabel = 'runner'
    ) THEN
        ALTER TYPE public.user_role RENAME VALUE 'runner' TO 'athlete';
    END IF;
END $$;

-- 2. Update default role on public.profiles
ALTER TABLE public.profiles
    ALTER COLUMN role SET DEFAULT 'athlete'::public.user_role;

-- 3. Update handle_new_user() trigger function to accept 'creator' (and legacy 'photographer')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    raw_role TEXT;
    assigned_role public.user_role;
BEGIN
    raw_role := lower(COALESCE(new.raw_user_meta_data->>'role', ''));

    IF raw_role IN ('creator', 'photographer') THEN
        assigned_role := 'creator'::public.user_role;
    ELSE
        assigned_role := 'athlete'::public.user_role;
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
        new.raw_user_meta_data->>'avatar_url'
    );

    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 4. Update approval publish trigger if it exists (checks 'creator' role)
CREATE OR REPLACE FUNCTION public.enforce_photographer_approval_on_publish()
RETURNS TRIGGER AS $$
DECLARE
    owner_approved BOOLEAN;
    owner_role public.user_role;
BEGIN
    IF NEW.is_published = true AND (TG_OP = 'INSERT' OR COALESCE(OLD.is_published, false) = false) THEN
        SELECT is_approved, role INTO owner_approved, owner_role
        FROM public.profiles
        WHERE id = NEW.photographer_id;

        IF owner_role = 'creator'::public.user_role AND COALESCE(owner_approved, false) = false THEN
            RAISE EXCEPTION 'Your creator account must be approved by an admin before publishing albums.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Verify current enum values and profile counts
SELECT role, COUNT(*) AS users_count
FROM public.profiles
GROUP BY role
ORDER BY role;
