-- Reverses 20261111120000_seller_trust.sql. Removes the read-only function and its two indexes; no data is touched.
BEGIN;
DROP FUNCTION IF EXISTS public.get_seller_trust(uuid[]);
DROP INDEX IF EXISTS public.idx_messages_conversation_sender;
DROP INDEX IF EXISTS public.idx_conversations_seller;
COMMIT;
