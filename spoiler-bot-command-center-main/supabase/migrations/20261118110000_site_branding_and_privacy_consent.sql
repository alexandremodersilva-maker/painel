ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS brand_primary text NOT NULL DEFAULT '#68d5b3',
  ADD COLUMN IF NOT EXISTS brand_accent text NOT NULL DEFAULT '#e89bb6';

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_brand_primary_check,
  DROP CONSTRAINT IF EXISTS site_settings_brand_accent_check;

ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_brand_primary_check
    CHECK (brand_primary ~ '^#[0-9A-Fa-f]{6}$'),
  ADD CONSTRAINT site_settings_brand_accent_check
    CHECK (brand_accent ~ '^#[0-9A-Fa-f]{6}$');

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
      OR NEW.raw_user_meta_data->>'privacy_policy_version' IS DISTINCT FROM '2026-11-18'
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
