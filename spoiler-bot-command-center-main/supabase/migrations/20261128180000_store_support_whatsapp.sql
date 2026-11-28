ALTER TABLE public.store_support_tickets
  ADD COLUMN customer_whatsapp text;

ALTER TABLE public.store_support_tickets
  ADD CONSTRAINT store_support_tickets_customer_whatsapp_check
  CHECK (
    customer_whatsapp IS NULL
    OR customer_whatsapp ~ '^[+][1-9][0-9]{7,14}$'
  );
