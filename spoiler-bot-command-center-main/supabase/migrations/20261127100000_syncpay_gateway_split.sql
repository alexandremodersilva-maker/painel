ALTER TABLE public.gateway_split_settings
  ADD CONSTRAINT gateway_split_syncpay_configuration_check
  CHECK (
    provider <> 'syncpay'
    OR NOT enabled
    OR (percent > 0 AND percent < 100 AND percent = trunc(percent) AND btrim(recipient) <> '')
  );

INSERT INTO public.gateway_split_settings (provider)
VALUES ('syncpay')
ON CONFLICT (provider) DO NOTHING;
