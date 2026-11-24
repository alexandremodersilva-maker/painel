CREATE TABLE IF NOT EXISTS public.gateway_split_settings (
  provider text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (percent >= 0 AND percent < 100),
  recipient text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

ALTER TABLE public.gateway_split_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gateway_split_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.gateway_split_settings TO service_role;

INSERT INTO public.gateway_split_settings (provider)
VALUES ('nxgate'), ('nexuspag')
ON CONFLICT (provider) DO NOTHING;
