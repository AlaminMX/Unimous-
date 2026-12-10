ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS cross_check boolean NOT NULL DEFAULT false;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS pending_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS feed_at bigint;

UPDATE public.messages SET feed_at = created_at WHERE feed_at IS NULL;
ALTER TABLE public.messages ALTER COLUMN feed_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_room_feed_id ON public.messages (room_id, feed_at, id);

CREATE OR REPLACE FUNCTION public.prepare_room_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  cross_check_enabled boolean;
  creator text;
  author text;
BEGIN
  SELECT r.cross_check, r.creator_id::text, p.user_id::text
    INTO cross_check_enabled, creator, author
    FROM public.rooms r
    LEFT JOIN public.room_participants p ON p.room_id = r.id AND p.id = NEW.participant_id
    WHERE r.id = NEW.room_id
    FOR SHARE OF r;

  NEW.feed_at := NEW.created_at;
  NEW.pending_approval := COALESCE(cross_check_enabled, false) AND author IS DISTINCT FROM creator;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prepare_room_message() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_room_message() TO service_role;

DROP TRIGGER IF EXISTS prepare_room_message ON public.messages;
CREATE TRIGGER prepare_room_message
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.prepare_room_message();
