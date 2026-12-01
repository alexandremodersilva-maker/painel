alter table public.marketing_sales
  add column if not exists account_id uuid references public.marketing_accounts (id) on delete set null,
  add column if not exists gateway text not null default 'Pix';

create index if not exists marketing_sales_account_created_idx
  on public.marketing_sales (account_id, created_at desc);
