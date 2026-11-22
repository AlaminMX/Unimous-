CREATE TABLE IF NOT EXISTS public.reports (
  id text PRIMARY KEY,
  reporter_id text NOT NULL,
  room_id uuid NOT NULL,
  message_id text,
  category text NOT NULL,
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'INVESTIGATING', 'RESOLVED', 'ESCALATED')),
  created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_message ON public.reports (message_id);
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON public.reports (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_reports_once
  ON public.reports (reporter_id, room_id, COALESCE(message_id, 'ROOM'));

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  admin_id text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}',
  created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.rooms, public.room_participants, public.messages, public.reports, public.audit_logs
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.rooms, public.room_participants, public.messages, public.reports, public.audit_logs
  TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO service_role;

REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name) ON public.profiles TO authenticated;
DROP POLICY IF EXISTS "Users can update display_name only" ON public.profiles;
CREATE POLICY "Users can update display_name only" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.purge_room(target_room_id uuid, purge_time bigint)
RETURNS SETOF public.rooms
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  purged_room public.rooms;
BEGIN
  UPDATE public.rooms
  SET purged_at = COALESCE(purged_at, purge_time)
  WHERE id = target_room_id
  RETURNING * INTO purged_room;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  DELETE FROM public.messages WHERE room_id = target_room_id;
  RETURN NEXT purged_room;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.purge_room(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_room(uuid, bigint) TO service_role;

-- Serialize new message writes with the purge's update to the parent room.
CREATE OR REPLACE FUNCTION public.reject_message_in_purged_room()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  room_purged_at bigint;
BEGIN
  SELECT purged_at INTO room_purged_at
  FROM public.rooms WHERE id = NEW.room_id FOR SHARE;

  IF room_purged_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot write a message to a purged room' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reject_message_in_purged_room() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_message_in_purged_room() TO service_role;
DROP TRIGGER IF EXISTS reject_message_in_purged_room ON public.messages;
CREATE TRIGGER reject_message_in_purged_room
  BEFORE INSERT OR UPDATE OF room_id ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.reject_message_in_purged_room();
