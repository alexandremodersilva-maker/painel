alter table public.marketing_daily_metrics
  add column if not exists account_id uuid
  references public.marketing_accounts (id) on delete cascade;

alter table public.marketing_daily_metrics
  drop constraint if exists marketing_daily_metrics_pkey;

create unique index if not exists marketing_daily_metrics_account_day_idx
  on public.marketing_daily_metrics (account_id, day);
