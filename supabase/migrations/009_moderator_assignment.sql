ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS assigned_moderator_id text;

CREATE OR REPLACE FUNCTION public.assign_moderation_report(
  report_id text, moderator_id text, actor_id text, audit_id text, now_ms bigint
)
RETURNS public.reports
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  previous_assignee text;
  updated public.reports;
BEGIN
  SELECT assigned_moderator_id INTO previous_assignee FROM public.reports WHERE id = report_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.reports SET assigned_moderator_id = moderator_id WHERE id = report_id RETURNING * INTO updated;
  IF previous_assignee IS DISTINCT FROM moderator_id THEN
    INSERT INTO public.audit_logs (id, admin_id, action, target_type, target_id, context, created_at)
    VALUES (audit_id, actor_id, 'ASSIGN_REPORT', 'REPORT', report_id,
      jsonb_build_object('previous_moderator_id', previous_assignee, 'moderator_id', moderator_id), now_ms);
  END IF;
  RETURN updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_moderation_report(text, text, text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_moderation_report(text, text, text, text, bigint) TO service_role;
