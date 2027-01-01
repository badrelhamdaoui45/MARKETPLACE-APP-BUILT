-- ============================================================================
-- PHASE 2: PAYMENT PROOFS PRIVACY HARDENING (SAFE & IDEMPOTENT)
-- Run in Supabase Dashboard -> SQL Editor (project: oefepjgwjtykmgbumbef)
-- ============================================================================

-- 1. Make payment-proofs bucket PRIVATE (stops public browsing of bank receipts)
UPDATE storage.buckets
SET public = false
WHERE id = 'payment-proofs';

-- 2. Replace wide-open policies on payment-proofs
DROP POLICY IF EXISTS "payment_proof_select" ON storage.objects;
DROP POLICY IF EXISTS "payment_proof_insert" ON storage.objects;
DROP POLICY IF EXISTS "payment_proof_auth_insert" ON storage.objects;
DROP POLICY IF EXISTS "payment_proof_authorized_select" ON storage.objects;

-- Only authenticated users can upload payment proofs
CREATE POLICY "payment_proof_auth_insert"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id = 'payment-proofs');

-- Only the buyer (uploader), the transaction's creator, or an admin can view a proof
CREATE POLICY "payment_proof_authorized_select"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'payment-proofs'
        AND (
            auth.uid() = owner
            OR EXISTS (
                SELECT 1 FROM public.profiles
                WHERE id = auth.uid() AND role = 'admin'::public.user_role
            )
            OR EXISTS (
                SELECT 1 FROM public.transactions t
                WHERE (t.payment_proof_url = storage.objects.name OR t.payment_proof_url LIKE '%' || storage.objects.name)
                  AND (t.buyer_id = auth.uid() OR t.photographer_id = auth.uid())
            )
        )
    );

NOTIFY pgrst, 'reload schema';
