ALTER TABLE public.telegram_users
  ADD COLUMN IF NOT EXISTS awaiting_pix_customer_data boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pending_pix_gateway_id uuid REFERENCES public.gateways(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pending_pix_upsell_selected boolean NOT NULL DEFAULT false;
