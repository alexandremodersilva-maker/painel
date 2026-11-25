ALTER TABLE public.bots
  ADD COLUMN IF NOT EXISTS preview_media_auto_delete boolean NOT NULL DEFAULT true;
