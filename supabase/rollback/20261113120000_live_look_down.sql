-- Reverses 20261113120000_live_look.sql. Live-look messages are kept as plain text (their files stay
-- in the bucket) so no conversation loses history.

BEGIN;

DROP FUNCTION IF EXISTS public.send_live_look(uuid, text, text, integer, numeric, uuid);
DROP FUNCTION IF EXISTS public.request_live_look(uuid, uuid);
DROP TRIGGER IF EXISTS guard_chat_video ON public.messages;
DROP FUNCTION IF EXISTS public.guard_chat_video();

UPDATE public.messages SET kind = 'text', payload = NULL, action = NULL
WHERE kind IN ('live_request', 'live_look');
UPDATE public.messages SET attachment_type = 'file' WHERE attachment_type = 'video';

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'action', 'offer', 'offer_response', 'quote', 'quote_response', 'payment', 'promise', 'receipt', 'handover'));
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_attachment_type_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_attachment_type_check
  CHECK (attachment_type IS NULL OR attachment_type IN ('image', 'file', 'voice'));

DROP POLICY IF EXISTS "WaveChat senders remove their attachments" ON storage.objects;
CREATE POLICY "WaveChat senders remove their attachments" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'wavechat' AND owner = auth.uid());

COMMIT;
