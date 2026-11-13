-- WaveChat "Show me the car now": a buyer asks for a live look, and the seller has 30 minutes to
-- answer with a photo or a video of up to 15 seconds taken with the in-app camera. The camera stamps
-- "LIVE" with the date and time and the Motorcars.ng mark on the picture. The database proves the
-- timing: the file must have been uploaded by the seller after the buyer asked, and the card shows
-- the server's own times, not the phone's clock.
-- Requires 20261108120000_wavechat_conversation_features.sql.
-- Reverse with supabase/rollback/20261113120000_live_look_down.sql.

BEGIN;

-- 1. Message kinds and the video attachment type
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'action', 'offer', 'offer_response', 'quote', 'quote_response', 'payment', 'promise',
                  'receipt', 'handover', 'live_request', 'live_look'));

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_attachment_type_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_attachment_type_check
  CHECK (attachment_type IS NULL OR attachment_type IN ('image', 'file', 'voice', 'video'));

-- Videos in chat only arrive as live looks, so an old clip can't be passed off as one
CREATE OR REPLACE FUNCTION public.guard_chat_video()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF public.is_restricted_api_caller() AND NEW.attachment_type = 'video' THEN
    RAISE EXCEPTION 'Videos are sent as live looks';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_chat_video ON public.messages;
CREATE TRIGGER guard_chat_video BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_chat_video();

-- 2. The chat bucket accepts the camera's video formats
UPDATE storage.buckets
SET allowed_mime_types = ARRAY(SELECT DISTINCT unnest(coalesce(allowed_mime_types, '{}') || ARRAY['video/mp4', 'video/webm']))
WHERE id = 'wavechat';

-- Live looks are evidence: their files can't be removed afterwards
DROP POLICY IF EXISTS "WaveChat senders remove their attachments" ON storage.objects;
CREATE POLICY "WaveChat senders remove their attachments" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'wavechat' AND owner = auth.uid() AND (storage.foldername(name))[2] IS DISTINCT FROM 'live');

-- 3. The buyer asks
CREATE OR REPLACE FUNCTION public.request_live_look(_conversation_id uuid, _client_event_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  me uuid := auth.uid();
  c public.conversations%ROWTYPE;
  existing uuid;
  asked_today integer;
  msg_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use WaveChat'; END IF;
  IF public.feature_mode('wavechat') <> 'motorcars' THEN RAISE EXCEPTION 'WaveChat is not available yet'; END IF;

  IF _client_event_id IS NOT NULL THEN
    SELECT id INTO existing FROM public.messages WHERE client_event_id = _client_event_id;
    IF existing IS NOT NULL THEN RETURN existing; END IF;
  END IF;

  SELECT * INTO c FROM public.conversations WHERE id = _conversation_id FOR UPDATE;
  IF NOT FOUND OR me NOT IN (c.buyer_id, c.seller_id) THEN RAISE EXCEPTION 'Conversation not found'; END IF;
  IF me <> c.buyer_id THEN RAISE EXCEPTION 'Only the buyer can ask for a live look'; END IF;
  IF c.stage NOT IN ('enquiry', 'inspection', 'offer', 'agreed') THEN
    RAISE EXCEPTION 'Live looks are for cars still being discussed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.car_listings WHERE id = c.listing_id AND availability_status = 'available') THEN
    RAISE EXCEPTION 'This car is not marked available';
  END IF;

  IF EXISTS (SELECT 1 FROM public.messages
             WHERE conversation_id = c.id AND kind = 'live_request' AND payload ->> 'status' = 'open'
               AND created_at > now() - interval '30 minutes') THEN
    RAISE EXCEPTION 'You have already asked. The seller has 30 minutes to reply.';
  END IF;
  SELECT count(*) INTO asked_today FROM public.messages
  WHERE conversation_id = c.id AND kind = 'live_request' AND created_at > now() - interval '24 hours';
  IF asked_today >= 3 THEN
    RAISE EXCEPTION 'You can ask for a live look up to 3 times a day in each conversation';
  END IF;

  INSERT INTO public.messages (conversation_id, sender_id, content, kind, action, payload, client_event_id)
  VALUES (c.id, me, 'Can you show me the car right now? Please send a live photo or a short video.',
          'live_request', 'request_live_look',
          jsonb_build_object('status', 'open', 'expires_at', now() + interval '30 minutes'), _client_event_id)
  RETURNING id INTO msg_id;
  UPDATE public.conversations SET updated_at = now() WHERE id = c.id;
  RETURN msg_id;
END;
$$;

-- 4. The seller answers with a file uploaded after the request
CREATE OR REPLACE FUNCTION public.send_live_look(
  _request_id uuid,
  _path text,
  _type text,
  _size integer,
  _seconds numeric DEFAULT NULL,
  _client_event_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  me uuid := auth.uid();
  r public.messages%ROWTYPE;
  c public.conversations%ROWTYPE;
  uploaded_at timestamptz;
  uploaded_by uuid;
  existing uuid;
  msg_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in to use WaveChat'; END IF;
  IF public.feature_mode('wavechat') <> 'motorcars' THEN RAISE EXCEPTION 'WaveChat is not available yet'; END IF;

  IF _client_event_id IS NOT NULL THEN
    SELECT id INTO existing FROM public.messages WHERE client_event_id = _client_event_id;
    IF existing IS NOT NULL THEN RETURN existing; END IF;
  END IF;

  SELECT * INTO r FROM public.messages WHERE id = _request_id AND kind = 'live_request' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That request was not found'; END IF;
  SELECT * INTO c FROM public.conversations WHERE id = r.conversation_id FOR UPDATE;
  IF me IS DISTINCT FROM c.seller_id THEN RAISE EXCEPTION 'Only the seller can answer a live look'; END IF;
  IF r.payload ->> 'status' <> 'open' THEN RAISE EXCEPTION 'This request has already been answered'; END IF;
  IF r.created_at <= now() - interval '30 minutes' THEN
    RAISE EXCEPTION 'This request has expired. The buyer can ask again.';
  END IF;

  IF _type NOT IN ('image', 'video') THEN RAISE EXCEPTION 'Send a photo or a video'; END IF;
  IF _type = 'video' AND (_seconds IS NULL OR _seconds <= 0 OR _seconds > 15.5) THEN
    RAISE EXCEPTION 'Live videos can be up to 15 seconds';
  END IF;
  IF _size IS NULL OR _size NOT BETWEEN 1 AND 10485760 THEN RAISE EXCEPTION 'That file is not valid'; END IF;
  IF _path NOT LIKE c.id::text || '/live/%' THEN RAISE EXCEPTION 'That file is not valid'; END IF;

  SELECT o.created_at, o.owner INTO uploaded_at, uploaded_by
  FROM storage.objects o WHERE o.bucket_id = 'wavechat' AND o.name = _path;
  IF uploaded_at IS NULL OR uploaded_by IS DISTINCT FROM me THEN RAISE EXCEPTION 'Upload the file first'; END IF;
  IF uploaded_at < r.created_at THEN RAISE EXCEPTION 'A live look must be taken after the buyer asks'; END IF;

  INSERT INTO public.messages (conversation_id, sender_id, content, kind, action, payload, client_event_id,
                               attachment_path, attachment_type, attachment_name, attachment_size, attachment_duration)
  VALUES (c.id, me, CASE _type WHEN 'image' THEN 'Live photo of the car' ELSE 'Live video of the car' END,
          'live_look', 'send_live_look',
          jsonb_build_object('request_id', r.id, 'requested_at', r.created_at, 'uploaded_at', uploaded_at,
                             'reply_seconds', round(extract(epoch FROM uploaded_at - r.created_at))),
          _client_event_id, _path, _type,
          CASE _type WHEN 'image' THEN 'live-photo.jpg' ELSE 'live-video' END,
          _size, CASE WHEN _type = 'video' THEN ceil(_seconds)::int END)
  RETURNING id INTO msg_id;

  UPDATE public.messages SET payload = payload || jsonb_build_object('status', 'answered', 'answer_id', msg_id)
  WHERE id = r.id;
  UPDATE public.conversations SET updated_at = now() WHERE id = c.id;
  RETURN msg_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_live_look(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_live_look(uuid, text, text, integer, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_live_look(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_live_look(uuid, text, text, integer, numeric, uuid) TO authenticated;

COMMIT;
