-- ============================================================================
-- MIGRATION: PHOTOGRAPHER ACCOUNT APPROVAL WORKFLOW
-- Run this in Supabase Dashboard -> SQL Editor (project: oefepjgwjtykmgbumbef)
-- ============================================================================

-- 1. Add approval columns to public.profiles
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS is_approved BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP WITH TIME ZONE;

-- Constrain approval_status values
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'profiles_approval_status_check'
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_approval_status_check
            CHECK (approval_status IN ('pending', 'approved', 'rejected'));
    END IF;
END $$;

-- 2. Backfill existing accounts so current photographers & admins are NOT locked out
UPDATE public.profiles
SET
    is_approved = true,
    approval_status = 'approved',
    approved_at = COALESCE(approved_at, now())
WHERE role IN ('photographer', 'admin')
  AND approval_status = 'pending'
  AND is_approved = false;

-- 3. Security trigger: only admins (or service_role) can change approval fields
CREATE OR REPLACE FUNCTION public.prevent_self_approval()
RETURNS TRIGGER AS $$
DECLARE
    caller_role public.user_role;
BEGIN
    IF (
        NEW.is_approved IS DISTINCT FROM OLD.is_approved
        OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
        OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
    ) THEN
        -- Allow SQL editor / service_role (auth.uid() IS NULL)
        IF auth.uid() IS NULL THEN
            RETURN NEW;
        END IF;

        SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid();
        IF caller_role IS DISTINCT FROM 'admin'::public.user_role THEN
            RAISE EXCEPTION 'Only administrators can change photographer approval status.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_prevent_self_approval ON public.profiles;
CREATE TRIGGER trg_prevent_self_approval
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_self_approval();

-- 4. Security trigger: prevent unapproved photographers from publishing albums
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

        IF owner_role = 'photographer'::public.user_role AND COALESCE(owner_approved, false) = false THEN
            RAISE EXCEPTION 'Your photographer account must be approved by an admin before publishing albums.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_enforce_approval_on_publish ON public.albums;
CREATE TRIGGER trg_enforce_approval_on_publish
    BEFORE INSERT OR UPDATE OF is_published ON public.albums
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_photographer_approval_on_publish();
