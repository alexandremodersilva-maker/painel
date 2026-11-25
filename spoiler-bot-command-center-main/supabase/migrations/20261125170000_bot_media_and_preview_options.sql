ALTER TABLE public.bots
  ADD COLUMN IF NOT EXISTS preview_button_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.bot_start_events
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS username text;

ALTER TABLE public.bot_message_media
  DROP CONSTRAINT IF EXISTS bot_message_media_bot_id_stage_key,
  ADD COLUMN IF NOT EXISTS position integer NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS bot_message_media_bot_stage_position_idx
  ON public.bot_message_media (bot_id, stage, position);
