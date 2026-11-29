WITH ranked_active_flows AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY bot_id
      ORDER BY updated_at DESC, created_at DESC, id
    ) AS position
  FROM public.bot_automation_flows
  WHERE active = true
)
UPDATE public.bot_automation_flows AS flow
SET active = false, updated_at = now()
FROM ranked_active_flows AS ranked
WHERE flow.id = ranked.id
  AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS bot_automation_flows_one_active_per_bot_idx
  ON public.bot_automation_flows (bot_id)
  WHERE active = true;
