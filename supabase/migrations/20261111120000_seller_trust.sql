-- Seller trust record: what buyers see about how a seller behaves, built only from records Motorcars
-- already keeps. No score is stored; every fact is counted fresh when asked for.
-- * Replies: buyer enquiries in the last 90 days that are at least a day old, how many the seller
--   answered within 24 hours, and the typical (median) time to the first answer
-- * Sales: final receipts the buyer confirmed in WaveChat
-- * Conscience: sealed cycles and clean cycles (only while Conscience is on)
-- * Upheld reports: availability lies an admin upheld in the last 12 months
-- * Identity: verified dealer, phone verified on MID (only while MID is on), member since
-- The level shown to buyers is worked out from these facts in the app (src/lib/trust.ts).
-- Requires, in order: every migration up to 20261110120000_argus.sql.
-- Adds two indexes and one read-only function; no table or row is changed.
-- Reverse with supabase/rollback/20261111120000_seller_trust_down.sql.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_conversations_seller ON public.conversations (seller_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_sender ON public.messages (conversation_id, sender_id, created_at);

CREATE OR REPLACE FUNCTION public.get_seller_trust(_seller_ids uuid[])
RETURNS TABLE (
  seller_id uuid,
  member_since timestamptz,
  verified_dealer boolean,
  phone_verified boolean,
  enquiries integer,
  replied_within_day integer,
  median_reply_minutes integer,
  confirmed_sales integer,
  cycles_sealed integer,
  clean_cycles integer,
  upheld_reports integer
)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH sellers AS (
    -- At most 50 sellers per call, enough for a page of listings
    SELECT DISTINCT s AS id FROM unnest(_seller_ids[1:50]) AS s WHERE s IS NOT NULL
  ),
  asked AS (
    -- The buyer's first message in each conversation
    SELECT c.seller_id, c.id AS conversation_id,
           (SELECT min(m.created_at) FROM public.messages m
            WHERE m.conversation_id = c.id AND m.sender_id = c.buyer_id) AS asked_at
    FROM public.conversations c
    JOIN sellers s ON s.id = c.seller_id
  ),
  answered AS (
    SELECT a.seller_id, a.asked_at,
           (SELECT min(m.created_at) FROM public.messages m
            WHERE m.conversation_id = a.conversation_id AND m.sender_id = a.seller_id AND m.created_at >= a.asked_at) AS answered_at
    FROM asked a
    -- A day old at least, so a question asked an hour ago doesn't count as missed
    WHERE a.asked_at > now() - interval '90 days' AND a.asked_at <= now() - interval '1 day'
  ),
  replies AS (
    SELECT seller_id,
           count(*)::int AS enquiries,
           count(*) FILTER (WHERE answered_at <= asked_at + interval '24 hours')::int AS replied_within_day,
           round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM answered_at - asked_at) / 60)
                 FILTER (WHERE answered_at IS NOT NULL))::int AS median_reply_minutes
    FROM answered
    GROUP BY seller_id
  )
  SELECT
    s.id,
    u.created_at,
    EXISTS (SELECT 1 FROM public.dealers d WHERE d.user_id = s.id AND d.status = 'verified'),
    CASE WHEN public.feature_mode('mid') = 'motorcars'
         THEN coalesce((SELECT mi.phone_verified FROM public.mid_identities mi WHERE mi.user_id = s.id), false) END,
    coalesce(r.enquiries, 0),
    coalesce(r.replied_within_day, 0),
    r.median_reply_minutes,
    (SELECT count(*)::int FROM public.sale_receipts sr
     WHERE sr.seller_id = s.id AND sr.kind = 'final' AND sr.buyer_confirmed_at IS NOT NULL),
    CASE WHEN public.feature_mode('conscience') = 'motorcars'
         THEN (SELECT count(*)::int FROM public.conscience_cycles k WHERE k.seller_id = s.id AND k.outcome IN ('clean', 'flagged')) END,
    CASE WHEN public.feature_mode('conscience') = 'motorcars'
         THEN (SELECT count(*)::int FROM public.conscience_cycles k WHERE k.seller_id = s.id AND k.outcome = 'clean') END,
    (SELECT count(*)::int FROM public.conscience_findings f
     WHERE f.seller_id = s.id AND f.kind = 'availability_lie' AND f.status = 'upheld'
       AND coalesce(f.closed_at, f.opened_at) > now() - interval '12 months')
  FROM sellers s
  -- Only real accounts get a record
  JOIN auth.users u ON u.id = s.id
  LEFT JOIN replies r ON r.seller_id = s.id
$$;

REVOKE ALL ON FUNCTION public.get_seller_trust(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_seller_trust(uuid[]) TO anon, authenticated;

COMMIT;
