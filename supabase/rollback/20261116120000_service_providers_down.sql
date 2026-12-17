-- Reverses 20261116120000_service_providers.sql. This DELETES every service provider record.
-- The two storage buckets and their files are left in place; empty and remove them from the
-- Supabase Storage screen if they are no longer wanted.

BEGIN;

DROP POLICY IF EXISTS "Anyone views service provider photos" ON storage.objects;
DROP POLICY IF EXISTS "Providers upload their own photos" ON storage.objects;
DROP POLICY IF EXISTS "Providers remove their own photos" ON storage.objects;
DROP POLICY IF EXISTS "Providers and admins read provider documents" ON storage.objects;
DROP POLICY IF EXISTS "Providers upload their own documents" ON storage.objects;

DROP FUNCTION IF EXISTS public.get_service_category_counts();
DROP FUNCTION IF EXISTS public.get_public_service_provider(uuid);
DROP FUNCTION IF EXISTS public.get_public_service_providers(text, text);
DROP TABLE IF EXISTS public.service_providers;
DROP FUNCTION IF EXISTS public.guard_service_provider();
DROP FUNCTION IF EXISTS public.are_service_provider_photo_urls(text[]);

COMMIT;
