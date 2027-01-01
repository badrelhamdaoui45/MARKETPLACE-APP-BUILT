-- ============================================================================
-- PHASE 1: SECURITY HARDENING MIGRATION (SAFE & IDEMPOTENT)
-- Run in Supabase Dashboard -> SQL Editor (project: oefepjgwjtykmgbumbef)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROTECT SENSITIVE COLUMNS ON public.profiles
-- Prevents any non-admin user from changing their own role, plan, limits,
-- commission override, or approval status via direct API calls.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_admin_fields()
RETURNS TRIGGER AS $$
DECLARE
    caller_role public.user_role;
BEGIN
    -- Allow SQL editor / service_role / auth triggers (auth.uid() IS NULL)
    IF auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;

    IF (
        NEW.role IS DISTINCT FROM OLD.role
        OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
        OR NEW.is_approved IS DISTINCT FROM OLD.is_approved
        OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
        OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
        OR (to_jsonb(NEW) -> 'custom_upload_limit') IS DISTINCT FROM (to_jsonb(OLD) -> 'custom_upload_limit')
        OR (to_jsonb(NEW) -> 'custom_commission_percent') IS DISTINCT FROM (to_jsonb(OLD) -> 'custom_commission_percent')
    ) THEN
        SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid();
        IF caller_role IS DISTINCT FROM 'admin'::public.user_role THEN
            RAISE EXCEPTION 'Only administrators can modify role, plan, limits, commission, or approval status.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Replace the narrower approval-only trigger with the full profile guard
DROP TRIGGER IF EXISTS trg_prevent_self_approval ON public.profiles;
DROP TRIGGER IF EXISTS trg_protect_profile_admin_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_admin_fields
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_profile_admin_fields();

-- ----------------------------------------------------------------------------
-- 2. FIX public.transactions SELECT POLICY (REMOVE PUBLIC DATA LEAK)
-- Previously: `OR stripe_payment_intent_id IS NOT NULL` exposed EVERY Stripe
-- order (emails, amounts, order numbers, session IDs) to anyone!
-- Guest downloads remain unaffected because they go through stripe-service
-- (`get-download-urls`) using service_role.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "View transactions by owner or session" ON public.transactions;
CREATE POLICY "View transactions by owner or admin"
    ON public.transactions
    FOR SELECT
    USING (
        auth.uid() = buyer_id
        OR auth.uid() = photographer_id
        OR EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role = 'admin'::public.user_role
        )
    );

-- NOTE FOR PHASE 2:
-- Once server-side Stripe session verification is deployed in Cart.jsx / Edge Function,
-- run the block below to block clients from inserting forged paid orders directly:
--
-- DROP POLICY IF EXISTS "Allow transaction insertion for everyone" ON public.transactions;
-- CREATE POLICY "Allow pending or free transaction insertion"
--     ON public.transactions
--     FOR INSERT
--     WITH CHECK (
--         status = 'manual_pending'
--         OR (status = 'paid' AND payment_method = 'free' AND amount = 0)
--     );

-- ----------------------------------------------------------------------------
-- 3. LOCK DOWN original-photos STORAGE BUCKET
-- Previously: any buyer who bought 1 photo could download ALL originals in
-- that album directly from Storage because the policy only checked album_id.
-- All buyer downloads already go securely through stripe-service
-- (`get-download-urls`), which filters strictly by unlocked_photo_ids.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Buyers can download purchased originals" ON storage.objects;

-- ----------------------------------------------------------------------------
-- 4. UPDATE STORAGE UPLOAD POLICIES TO USE 'creator' ROLE
-- Matches the renamed user_role enum ('photographer' -> 'creator').
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public Photos Upload" ON storage.objects;
CREATE POLICY "Public Photos Upload"
    ON storage.objects
    FOR INSERT
    WITH CHECK (
        bucket_id = 'public-photos'
        AND auth.role() = 'authenticated'
        AND EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role IN ('creator'::public.user_role, 'admin'::public.user_role)
        )
    );

DROP POLICY IF EXISTS "Original Photos Upload" ON storage.objects;
CREATE POLICY "Original Photos Upload"
    ON storage.objects
    FOR INSERT
    WITH CHECK (
        bucket_id = 'original-photos'
        AND auth.role() = 'authenticated'
        AND EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role IN ('creator'::public.user_role, 'admin'::public.user_role)
        )
    );

-- ----------------------------------------------------------------------------
-- 5. PREVENT CREATORS FROM SELF-APPROVING THEIR OWN WITHDRAWALS
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Photographers can update their own withdrawals" ON public.withdrawals;

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
