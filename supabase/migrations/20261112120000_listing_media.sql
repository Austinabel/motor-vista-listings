-- Listing photos and video: up to 30 photos in the seller's chosen order (the first is the primary
-- photo) and one walk-around video of up to a minute. The app stamps "Motorcars.ng" on photos and
-- video on the seller's device before upload; files go to the existing public car-listing-images bucket.
-- Requires every migration up to 20261111120000_seller_trust.sql.
-- Adds columns and a trigger only; no existing row is changed. Older photos keep a null position and
-- are shown primary first, as before.
-- Reverse with supabase/rollback/20261112120000_listing_media_down.sql.

BEGIN;

ALTER TABLE public.car_listing_images ADD COLUMN IF NOT EXISTS position integer;
ALTER TABLE public.car_listing_images DROP CONSTRAINT IF EXISTS car_listing_images_position_check;
ALTER TABLE public.car_listing_images ADD CONSTRAINT car_listing_images_position_check CHECK (position >= 0 AND position < 30);

ALTER TABLE public.car_listings
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS video_poster_url text,
  ADD COLUMN IF NOT EXISTS video_seconds numeric(5, 1);
ALTER TABLE public.car_listings DROP CONSTRAINT IF EXISTS car_listings_video_seconds_check;
ALTER TABLE public.car_listings ADD CONSTRAINT car_listings_video_seconds_check CHECK (video_seconds > 0 AND video_seconds <= 61);
-- Videos and posters must be files in Motorcars' own bucket, not links to other sites
ALTER TABLE public.car_listings DROP CONSTRAINT IF EXISTS car_listings_video_url_check;
ALTER TABLE public.car_listings ADD CONSTRAINT car_listings_video_url_check CHECK (
  (video_url IS NULL OR video_url ~ '/storage/v1/object/public/car-listing-images/')
  AND (video_poster_url IS NULL OR video_poster_url ~ '/storage/v1/object/public/car-listing-images/')
);

-- At most 30 photos per car, whoever adds them
CREATE OR REPLACE FUNCTION public.limit_listing_images()
RETURNS trigger
LANGUAGE plpgsql
-- Definer, so the count sees every photo and the lock works whoever adds the photo
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Locking the listing makes two uploads at once queue up instead of both passing the count
  PERFORM 1 FROM public.car_listings WHERE id = NEW.listing_id FOR UPDATE;
  IF (SELECT count(*) FROM public.car_listing_images WHERE listing_id = NEW.listing_id) >= 30 THEN
    RAISE EXCEPTION 'A listing can have up to 30 photos';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS limit_listing_images ON public.car_listing_images;
CREATE TRIGGER limit_listing_images
  BEFORE INSERT ON public.car_listing_images
  FOR EACH ROW EXECUTE FUNCTION public.limit_listing_images();

COMMIT;
