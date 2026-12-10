-- Preview databases may already include this schema from their base snapshot.
CREATE TABLE IF NOT EXISTS public.message_reactions (
  message_id text NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  participant_id text NOT NULL REFERENCES public.room_participants(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 32),
  PRIMARY KEY (message_id, participant_id, emoji)
);

CREATE INDEX IF NOT EXISTS message_reactions_participant_idx ON public.message_reactions (participant_id);
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.message_reactions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO service_role;

CREATE OR REPLACE FUNCTION public.get_message_reactions(target_ids text[], viewer_id text)
RETURNS TABLE (message_id text, reactions jsonb, user_reactions text[])
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT grouped.message_id, jsonb_object_agg(grouped.emoji, grouped.total),
    COALESCE(array_agg(grouped.emoji ORDER BY grouped.emoji) FILTER (WHERE grouped.mine), ARRAY[]::text[])
  FROM (
    SELECT r.message_id, r.emoji, count(*) AS total,
      bool_or(p.user_id = viewer_id) AS mine
    FROM public.message_reactions r
    JOIN public.room_participants p ON p.id = r.participant_id
    WHERE r.message_id = ANY(target_ids)
    GROUP BY r.message_id, r.emoji
  ) grouped
  GROUP BY grouped.message_id;
$$;

CREATE OR REPLACE FUNCTION public.set_message_reaction(target_id text, actor_id text, reaction_emoji text, selected boolean DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- Serialize changes for this message, including legacy clients that send a toggle.
  PERFORM 1 FROM public.messages m
  JOIN public.room_participants p ON p.room_id = m.room_id
  WHERE m.id = target_id AND p.id = actor_id AND m.removed_at IS NULL AND m.hidden_at IS NULL
  FOR UPDATE OF m;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message unavailable' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(selected, NOT EXISTS (
    SELECT 1 FROM public.message_reactions r
    WHERE r.message_id = target_id AND r.participant_id = actor_id AND r.emoji = reaction_emoji
  )) THEN
    INSERT INTO public.message_reactions VALUES (target_id, actor_id, reaction_emoji) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.message_reactions r
    WHERE r.message_id = target_id AND r.participant_id = actor_id AND r.emoji = reaction_emoji;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_message_reactions(text[], text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_message_reaction(text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_message_reactions(text[], text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_message_reaction(text, text, text, boolean) TO service_role;
