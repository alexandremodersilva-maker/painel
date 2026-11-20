ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS christmas_decorations_enabled boolean NOT NULL DEFAULT true;
