-- Auto services, phase 1: a directory of mechanics, electricians, panel beaters and other providers.
-- Businesses and individuals can list for free. Every provider is reviewed by an admin before the
-- public can see them; workshops whose CAC papers an admin has checked get "Verified business".
-- The public reads providers only through the functions below, which never return CAC numbers,
-- documents, admin notes or the owner's account.
-- Reverse with supabase/rollback/20261116120000_service_providers_down.sql.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Providers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.are_service_provider_photo_urls(_urls text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT coalesce(bool_and(u LIKE '%/storage/v1/object/public/service-provider-photos/%'), true) FROM unnest(_urls) u
$$;

CREATE TABLE IF NOT EXISTS public.service_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('business', 'individual')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  categories text[] NOT NULL CHECK (
    cardinality(categories) BETWEEN 1 AND 5
    AND categories <@ ARRAY['mechanics', 'auto-electricians', 'panel-beaters', 'painters', 'diagnostics', 'tyres-wheels',
                            'ac-technicians', 'vehicle-inspection', 'spare-parts', 'auto-glass', 'vehicle-transport']),
  description text CHECK (description IS NULL OR length(description) <= 1000),
  state text NOT NULL CHECK (length(state) BETWEEN 2 AND 40),
  area text NOT NULL CHECK (length(btrim(area)) BETWEEN 2 AND 80),
  address text CHECK (address IS NULL OR length(address) <= 200),
  landmark text CHECK (landmark IS NULL OR length(landmark) <= 120),
  phone text NOT NULL CHECK (phone ~ '^0[789][01][0-9]{8}$'),
  whatsapp text CHECK (whatsapp IS NULL OR whatsapp ~ '^0[789][01][0-9]{8}$'),
  brands text[] NOT NULL DEFAULT '{}' CHECK (cardinality(brands) <= 20),
  opening_hours text CHECK (opening_hours IS NULL OR length(opening_hours) <= 120),
  years_experience integer CHECK (years_experience IS NULL OR years_experience BETWEEN 0 AND 70),
  mobile_service boolean NOT NULL DEFAULT false,
  emergency boolean NOT NULL DEFAULT false,
  photo_urls text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photo_urls) <= 8),
  cac_number text CHECK (cac_number IS NULL OR cac_number ~* '^(RC|BN|IT)?[ -]?[0-9]{4,9}$'),
  document_path text CHECK (document_path IS NULL OR length(document_path) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  verified_business boolean NOT NULL DEFAULT false,
  admin_note text CHECK (admin_note IS NULL OR length(admin_note) <= 500),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Businesses give an address customers can visit; individuals may work from a roadside spot or come to you
  CONSTRAINT service_providers_business_address CHECK (kind = 'individual' OR length(btrim(coalesce(address, ''))) >= 5),
  -- Photos must be files in Motorcars' own bucket
  CONSTRAINT service_providers_photo_urls CHECK (public.are_service_provider_photo_urls(photo_urls)),
  -- Only businesses carry the verified badge
  CONSTRAINT service_providers_verified_business CHECK (NOT verified_business OR kind = 'business')
);
CREATE INDEX IF NOT EXISTS idx_service_providers_public ON public.service_providers (status, state);
CREATE INDEX IF NOT EXISTS idx_service_providers_categories ON public.service_providers USING gin (categories);

-- Owners can't approve or verify themselves. Changing who they are sends an approved listing back
-- for review; a rejected provider who edits is reviewed again; a suspension stays until an admin lifts it.
CREATE OR REPLACE FUNCTION public.guard_service_provider()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at := now();
  IF NOT public.is_restricted_api_caller() THEN
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN NEW.reviewed_at := now(); END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.user_id := auth.uid();
    NEW.status := 'pending';
    NEW.verified_business := false;
    NEW.admin_note := NULL;
    NEW.reviewed_at := NULL;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  NEW.user_id := OLD.user_id;
  NEW.created_at := OLD.created_at;
  NEW.status := OLD.status;
  NEW.verified_business := OLD.verified_business;
  NEW.admin_note := OLD.admin_note;
  NEW.reviewed_at := OLD.reviewed_at;

  IF OLD.status = 'rejected' THEN
    NEW.status := 'pending';
  ELSIF OLD.status = 'approved'
    AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.kind IS DISTINCT FROM OLD.kind
         OR NEW.cac_number IS DISTINCT FROM OLD.cac_number OR NEW.document_path IS DISTINCT FROM OLD.document_path) THEN
    NEW.status := 'pending';
    NEW.verified_business := false;
  END IF;
  IF NEW.kind <> 'business' THEN NEW.verified_business := false; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_service_provider ON public.service_providers;
CREATE TRIGGER guard_service_provider BEFORE INSERT OR UPDATE ON public.service_providers
  FOR EACH ROW EXECUTE FUNCTION public.guard_service_provider();

ALTER TABLE public.service_providers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Providers and admins read provider records" ON public.service_providers;
CREATE POLICY "Providers and admins read provider records" ON public.service_providers
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "People register their own service business" ON public.service_providers;
CREATE POLICY "People register their own service business" ON public.service_providers
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Providers and admins update provider records" ON public.service_providers;
CREATE POLICY "Providers and admins update provider records" ON public.service_providers
  FOR UPDATE USING (user_id = auth.uid() OR public.is_admin()) WITH CHECK (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Providers and admins remove provider records" ON public.service_providers;
CREATE POLICY "Providers and admins remove provider records" ON public.service_providers
  FOR DELETE USING (user_id = auth.uid() OR public.is_admin());

-- ---------------------------------------------------------------------------
-- 2. Public reads: approved providers only, safe columns only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_service_providers(_category text DEFAULT NULL, _state text DEFAULT NULL)
RETURNS TABLE (
  id uuid, kind text, name text, categories text[], state text, area text, description text,
  mobile_service boolean, emergency boolean, verified_business boolean, years_experience integer,
  photo_url text, joined_at timestamptz
)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.id, p.kind, p.name, p.categories, p.state, p.area, left(p.description, 240),
         p.mobile_service, p.emergency, p.verified_business, p.years_experience,
         p.photo_urls[1], p.created_at
  FROM public.service_providers p
  WHERE p.status = 'approved'
    AND (_category IS NULL OR _category = ANY (p.categories))
    AND (_state IS NULL OR p.state = _state)
  ORDER BY p.verified_business DESC, p.created_at DESC
  LIMIT 300
$$;

CREATE OR REPLACE FUNCTION public.get_public_service_provider(_id uuid)
RETURNS TABLE (
  id uuid, kind text, name text, categories text[], description text, state text, area text,
  address text, landmark text, phone text, whatsapp text, brands text[], opening_hours text,
  years_experience integer, mobile_service boolean, emergency boolean, photo_urls text[],
  verified_business boolean, joined_at timestamptz
)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.id, p.kind, p.name, p.categories, p.description, p.state, p.area,
         p.address, p.landmark, p.phone, p.whatsapp, p.brands, p.opening_hours,
         p.years_experience, p.mobile_service, p.emergency, p.photo_urls,
         p.verified_business, p.created_at
  FROM public.service_providers p
  WHERE p.id = _id AND p.status = 'approved'
$$;

-- How many approved providers each service type has, for the directory's tiles
CREATE OR REPLACE FUNCTION public.get_service_category_counts()
RETURNS TABLE (category text, providers integer)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT c, count(*)::int FROM public.service_providers p, unnest(p.categories) c
  WHERE p.status = 'approved' GROUP BY c
$$;

REVOKE ALL ON FUNCTION public.get_public_service_providers(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_service_provider(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_service_category_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_service_providers(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_service_provider(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_service_category_counts() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Storage: public workshop photos, private CAC documents (one folder per account)
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('service-provider-photos', 'service-provider-photos', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('service-provider-documents', 'service-provider-documents', false, 5242880, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Anyone views service provider photos" ON storage.objects;
CREATE POLICY "Anyone views service provider photos" ON storage.objects
  FOR SELECT USING (bucket_id = 'service-provider-photos');
DROP POLICY IF EXISTS "Providers upload their own photos" ON storage.objects;
CREATE POLICY "Providers upload their own photos" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'service-provider-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Providers remove their own photos" ON storage.objects;
CREATE POLICY "Providers remove their own photos" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'service-provider-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Providers and admins read provider documents" ON storage.objects;
CREATE POLICY "Providers and admins read provider documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'service-provider-documents' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin()));
DROP POLICY IF EXISTS "Providers upload their own documents" ON storage.objects;
CREATE POLICY "Providers upload their own documents" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'service-provider-documents' AND (storage.foldername(name))[1] = auth.uid()::text);

COMMIT;
