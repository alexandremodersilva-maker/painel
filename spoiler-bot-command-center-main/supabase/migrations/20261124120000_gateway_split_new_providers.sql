ALTER TABLE public.gateway_split_settings
  ADD COLUMN IF NOT EXISTS payer_email text;

ALTER TABLE public.gateway_split_settings
  ADD CONSTRAINT gateway_split_new_provider_configuration_check
  CHECK (
    provider NOT IN ('omegapay', 'onixpayments', 'smokepay')
    OR NOT enabled
    OR (amount_cents > 0 AND btrim(recipient) <> '')
  );

INSERT INTO public.gateway_split_settings (provider)
VALUES ('omegapay'), ('onixpayments'), ('smokepay')
ON CONFLICT (provider) DO NOTHING;
