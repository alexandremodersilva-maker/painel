CREATE TABLE IF NOT EXISTS public.meta_pixel_settings (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  pixel_id text NOT NULL CHECK (pixel_id ~ '^[0-9]{5,20}$'),
  access_token text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.meta_pixel_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_pixel_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.meta_pixel_settings TO service_role;

CREATE TABLE IF NOT EXISTS public.meta_pixel_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pixel_id text NOT NULL,
  event_id text NOT NULL,
  event_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  message text,
  events_received integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, event_id)
);

CREATE INDEX IF NOT EXISTS meta_pixel_events_owner_created_idx
  ON public.meta_pixel_events (owner_id, created_at DESC);

ALTER TABLE public.meta_pixel_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_pixel_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.meta_pixel_events TO service_role;
