CREATE OR REPLACE FUNCTION public.enforce_site_signup_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  settings public.site_settings%ROWTYPE;
  current_users bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('site-global-user-limit'));

  SELECT * INTO settings
  FROM public.site_settings
  WHERE id = 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Não foi possível verificar as configurações de cadastro.';
  END IF;

  IF NOT settings.registration_enabled THEN
    RAISE EXCEPTION '%', settings.registration_message USING ERRCODE = 'check_violation';
  END IF;

  IF COALESCE(NEW.raw_app_meta_data->>'provider', 'email') = 'email'
    AND (
      NEW.raw_user_meta_data->>'privacy_policy_accepted' IS DISTINCT FROM 'true'
      OR NULLIF(NEW.raw_user_meta_data->>'privacy_policy_accepted_at', '') IS NULL
      OR NEW.raw_user_meta_data->>'privacy_policy_version' IS DISTINCT FROM '2026-11-24'
    )
  THEN
    RAISE EXCEPTION 'Leia e aceite a Política de Privacidade antes de criar a conta.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT count(*) INTO current_users FROM auth.users;
  IF current_users >= settings.max_users THEN
    RAISE EXCEPTION 'O limite global de % contas foi atingido.', settings.max_users
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_site_signup_limits() FROM PUBLIC, anon, authenticated;
