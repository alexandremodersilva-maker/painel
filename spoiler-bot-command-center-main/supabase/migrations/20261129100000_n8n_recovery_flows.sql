ALTER TABLE public.recovery_funnels
  ADD COLUMN IF NOT EXISTS flow_type text NOT NULL DEFAULT 'basic',
  ADD COLUMN IF NOT EXISTS workflow_json jsonb,
  ADD COLUMN IF NOT EXISTS n8n_workflow_id text,
  ADD COLUMN IF NOT EXISTS n8n_webhook_path text,
  ADD COLUMN IF NOT EXISTS n8n_action_token_hash text,
  ADD COLUMN IF NOT EXISTS n8n_active boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS flow_sync_error text;

ALTER TABLE public.recovery_funnels
  DROP CONSTRAINT IF EXISTS recovery_funnels_flow_type_check;

ALTER TABLE public.recovery_funnels
  ADD CONSTRAINT recovery_funnels_flow_type_check
  CHECK (
    flow_type IN ('basic', 'humanized', 'n8n')
    AND (flow_type <> 'n8n' OR workflow_json IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS recovery_funnels_n8n_workflow_id_key
  ON public.recovery_funnels (n8n_workflow_id)
  WHERE n8n_workflow_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS recovery_funnels_n8n_active_idx
  ON public.recovery_funnels (n8n_active, flow_type)
  WHERE flow_type = 'n8n';
