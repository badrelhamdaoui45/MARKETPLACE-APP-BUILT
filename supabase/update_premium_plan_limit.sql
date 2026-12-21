-- Update Premium plan limit to support 50,000 photos (enabling 20,000 photo uploads at once)
UPDATE public.pricing_plans
SET upload_limit = 50000
WHERE id = '00000000-0000-0000-0000-000000000003';
