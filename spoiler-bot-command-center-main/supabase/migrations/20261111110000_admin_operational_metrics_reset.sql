CREATE OR REPLACE FUNCTION public.admin_reset_operational_metrics(
  _updated_by uuid
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_logs_deleted bigint;
  v_starts_deleted bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _updated_by AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Acesso restrito ao painel administrativo.';
  END IF;

  DELETE FROM public.gateway_logs WHERE true;
  GET DIAGNOSTICS v_logs_deleted = ROW_COUNT;

  DELETE FROM public.bot_start_events WHERE true;
  GET DIAGNOSTICS v_starts_deleted = ROW_COUNT;

  INSERT INTO public.admin_activity_clears (scope_key, bot_id, cleared_at)
  VALUES ('*', NULL, now())
  ON CONFLICT (scope_key) DO UPDATE
    SET bot_id = NULL,
        cleared_at = EXCLUDED.cleared_at;

  RETURN v_logs_deleted + v_starts_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reset_operational_metrics(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_operational_metrics(uuid) TO service_role;
