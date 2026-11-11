-- Reverses 20261112120000_listing_media.sql. Removing the columns deletes the saved photo order and
-- the links to listing videos (the video files stay in storage). Photos themselves are kept.
BEGIN;
DROP TRIGGER IF EXISTS limit_listing_images ON public.car_listing_images;
DROP FUNCTION IF EXISTS public.limit_listing_images();
ALTER TABLE public.car_listings DROP CONSTRAINT IF EXISTS car_listings_video_url_check;
ALTER TABLE public.car_listings DROP CONSTRAINT IF EXISTS car_listings_video_seconds_check;
ALTER TABLE public.car_listings DROP COLUMN IF EXISTS video_seconds, DROP COLUMN IF EXISTS video_poster_url, DROP COLUMN IF EXISTS video_url;
ALTER TABLE public.car_listing_images DROP CONSTRAINT IF EXISTS car_listing_images_position_check;
ALTER TABLE public.car_listing_images DROP COLUMN IF EXISTS position;
COMMIT;
