CREATE TABLE IF NOT EXISTS public.bot_automation_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  flow_type text NOT NULL CHECK (flow_type IN ('base', 'n8n')),
  template_key text,
  flow_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  workflow_json jsonb,
  n8n_workflow_id text,
  n8n_webhook_path text,
  n8n_action_token_hash text,
  active boolean NOT NULL DEFAULT false,
  flow_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (
      flow_type = 'base'
      AND template_key IS NOT NULL
      AND template_key IN ('welcome', 'keyword_reply')
      AND workflow_json IS NULL
    )
    OR (flow_type = 'n8n' AND workflow_json IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS bot_automation_flows_n8n_workflow_id_idx
  ON public.bot_automation_flows (n8n_workflow_id)
  WHERE n8n_workflow_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS bot_automation_flows_bot_id_idx
  ON public.bot_automation_flows (bot_id, created_at DESC);

ALTER TABLE public.bot_automation_flows ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_automation_flows TO authenticated;

DROP POLICY IF EXISTS "owners manage bot automation flows" ON public.bot_automation_flows;
CREATE POLICY "owners manage bot automation flows" ON public.bot_automation_flows
  FOR ALL TO authenticated
  USING (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bots
      WHERE bots.id = bot_automation_flows.bot_id
        AND bots.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bots
      WHERE bots.id = bot_automation_flows.bot_id
        AND bots.owner_id = auth.uid()
    )
  );

UPDATE public.recovery_funnels
SET
  n8n_active = false,
  n8n_action_token_hash = NULL,
  flow_sync_error = 'Workflows n8n foram separados das sequências de recuperação; recrie-os em Automações do bot.'
WHERE flow_type = 'n8n';
