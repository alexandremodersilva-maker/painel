ALTER TABLE public.bot_automation_flows
  DROP CONSTRAINT IF EXISTS bot_automation_flows_check;

ALTER TABLE public.bot_automation_flows
  ADD CONSTRAINT bot_automation_flows_check
  CHECK (
    (
      flow_type = 'base'
      AND template_key IS NOT NULL
      AND template_key IN ('welcome', 'keyword_reply', 'sales')
      AND workflow_json IS NULL
    )
    OR (flow_type = 'n8n' AND workflow_json IS NOT NULL)
  );
