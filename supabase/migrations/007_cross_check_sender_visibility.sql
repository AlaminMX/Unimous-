ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS cross_check_submission boolean NOT NULL DEFAULT false;

-- Migration 006 advances feed_at only when a Cross-check message is approved.
UPDATE public.messages SET cross_check_submission = true
WHERE pending_approval OR feed_at > created_at;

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
  NEW.cross_check_submission := NEW.pending_approval;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prepare_room_message() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_room_message() TO service_role;

