ALTER TABLE public.spoilers
  ADD COLUMN IF NOT EXISTS caption_en text,
  ADD COLUMN IF NOT EXISTS caption_es text;

ALTER TABLE public.owner_settings
  ADD COLUMN IF NOT EXISTS store_preview_video text;
