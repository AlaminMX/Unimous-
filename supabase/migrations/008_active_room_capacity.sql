ALTER TABLE public.room_participants ADD COLUMN IF NOT EXISTS presence_until bigint;

CREATE INDEX IF NOT EXISTS room_participants_active_idx
ON public.room_participants (room_id, presence_until)
WHERE banned_at IS NULL AND presence_until IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enter_room_presence(
  target_room uuid, target_user text, verified_version integer, now_ms bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  room public.rooms%ROWTYPE;
  person public.room_participants%ROWTYPE;
  live boolean;
  created boolean;
  active_count integer := 0;
BEGIN
  SELECT * INTO room FROM public.rooms WHERE id = target_room FOR UPDATE;
  IF NOT FOUND OR room.purged_at IS NOT NULL OR room.suspended_at IS NOT NULL
      OR now_ms >= LEAST(room.available_until, room.created_at + 86400000) OR now_ms < room.scheduled_at THEN
    RAISE EXCEPTION 'ROOM_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO person FROM public.room_participants
    WHERE room_id = target_room AND user_id = target_user;
  created := NOT FOUND;

  IF person.banned_at IS NOT NULL THEN
    RAISE EXCEPTION 'ROOM_PARTICIPANT_BANNED' USING ERRCODE = 'P0001';
  END IF;
  IF room.password_hash IS NOT NULL AND room.creator_id <> target_user
      AND GREATEST(COALESCE(person.password_verified_version, 0), verified_version) <> room.password_version THEN
    RAISE EXCEPTION 'PASSWORD_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  live := room.closed_at IS NULL AND room.active_until > now_ms;
  IF live THEN
    SELECT count(*) INTO active_count FROM public.room_participants
      WHERE room_id = target_room AND banned_at IS NULL AND presence_until > now_ms;
    IF COALESCE(person.presence_until, 0) <= now_ms THEN
      IF active_count >= room.participant_cap THEN
        RAISE EXCEPTION 'ROOM_CAPACITY_REACHED' USING ERRCODE = 'P0001';
      END IF;
      active_count := active_count + 1;
    END IF;
  END IF;

  IF created THEN
    FOR attempt IN 1..20 LOOP
      INSERT INTO public.room_participants (
        id, room_id, user_id, anon_number, password_verified_version, first_joined_at, presence_until
      ) VALUES (
        'part_' || pg_catalog.gen_random_uuid()::text, target_room, target_user,
        100 + floor(pg_catalog.random() * 99900)::int, verified_version, now_ms,
        CASE WHEN live THEN now_ms + 30000 END
      ) ON CONFLICT (room_id, anon_number) DO NOTHING
      RETURNING * INTO person;
      EXIT WHEN FOUND;
    END LOOP;
    IF person.id IS NULL THEN
      RAISE EXCEPTION 'ANON_ALLOCATION_FAILED' USING ERRCODE = 'P0001';
    END IF;
  ELSIF live OR verified_version > person.password_verified_version THEN
    UPDATE public.room_participants
      SET presence_until = CASE WHEN live THEN GREATEST(person.presence_until, now_ms + 30000) ELSE person.presence_until END,
          password_verified_version = GREATEST(person.password_verified_version, verified_version)
      WHERE id = person.id RETURNING * INTO person;
  END IF;

  RETURN jsonb_build_object('participant', to_jsonb(person), 'is_new', created, 'active_count', active_count);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enter_room_presence(uuid, text, integer, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enter_room_presence(uuid, text, integer, bigint) TO service_role;
