ALTER TABLE public.gateway_split_settings
  ADD COLUMN IF NOT EXISTS payer_email text;
