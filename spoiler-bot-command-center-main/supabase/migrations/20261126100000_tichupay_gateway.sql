ALTER TABLE public.gateway_split_settings
  ADD CONSTRAINT gateway_split_tichupay_configuration_check
  CHECK (
    provider <> 'tichupay'
    OR NOT enabled
    OR (amount_cents > 0 AND btrim(recipient) <> '')
  );

INSERT INTO public.gateway_split_settings (provider)
VALUES ('tichupay')
ON CONFLICT (provider) DO NOTHING;
