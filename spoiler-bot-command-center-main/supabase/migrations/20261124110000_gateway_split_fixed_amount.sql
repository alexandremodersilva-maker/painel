ALTER TABLE public.gateway_split_settings
  ADD COLUMN amount_cents integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0);

UPDATE public.gateway_split_settings
SET enabled = false, updated_at = now()
WHERE enabled = true;
