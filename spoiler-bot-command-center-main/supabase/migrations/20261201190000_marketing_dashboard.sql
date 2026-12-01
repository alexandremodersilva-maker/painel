create table if not exists public.marketing_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 100),
  email text not null unique,
  password_hash text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.marketing_sales (
  id uuid primary key default gen_random_uuid(),
  customer_name text,
  amount_cents integer not null check (amount_cents > 0),
  region text not null check (region in ('br', 'international')),
  source text not null check (length(source) between 1 and 40),
  status text not null default 'approved' check (status in ('approved', 'pending')),
  created_at timestamptz not null default now()
);

create index if not exists marketing_sales_created_at_idx
  on public.marketing_sales (created_at desc);

create table if not exists public.marketing_daily_metrics (
  day date primary key,
  investment_cents integer not null default 0 check (investment_cents >= 0),
  updated_at timestamptz not null default now()
);

alter table public.marketing_accounts enable row level security;
alter table public.marketing_sales enable row level security;
alter table public.marketing_daily_metrics enable row level security;

revoke all on public.marketing_accounts from anon, authenticated;
revoke all on public.marketing_sales from anon, authenticated;
revoke all on public.marketing_daily_metrics from anon, authenticated;
grant all on public.marketing_accounts to service_role;
grant all on public.marketing_sales to service_role;
grant all on public.marketing_daily_metrics to service_role;
