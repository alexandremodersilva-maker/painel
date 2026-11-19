CREATE TABLE IF NOT EXISTS public.b8t_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{"format":"b8t","version":"1.0","name":"","nodes":[],"edges":[],"metadata":{}}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS b8t_flows_one_active_per_bot
  ON public.b8t_flows(bot_id) WHERE active;

ALTER TABLE public.b8t_flows ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.b8t_flows TO authenticated;
GRANT ALL ON public.b8t_flows TO service_role;

DROP POLICY IF EXISTS "owners manage b8t flows" ON public.b8t_flows;
CREATE POLICY "owners manage b8t flows" ON public.b8t_flows
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.ai_provider_settings (
  id integer PRIMARY KEY DEFAULT 1,
  provider text NOT NULL DEFAULT 'groq'
    CHECK (provider IN ('groq','gemini')),
  model text NOT NULL DEFAULT 'llama-3.3-70b-versatile',
  api_key text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
INSERT INTO public.ai_provider_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.ai_provider_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.ai_provider_settings TO authenticated;
GRANT ALL ON public.ai_provider_settings TO service_role;

CREATE TABLE IF NOT EXISTS public.b8t_flow_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id uuid NOT NULL REFERENCES public.b8t_flows(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  chat_id bigint NOT NULL,
  tg_user_id bigint,
  current_node_id text,
  variables jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(flow_id, bot_id, chat_id)
);
ALTER TABLE public.b8t_flow_sessions ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.b8t_flow_sessions TO service_role;

