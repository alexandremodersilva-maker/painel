alter table public.marketing_sales
  drop constraint if exists marketing_sales_account_id_fkey;

alter table public.marketing_sales
  add constraint marketing_sales_account_id_fkey
  foreign key (account_id)
  references public.marketing_accounts (id)
  on delete cascade;
