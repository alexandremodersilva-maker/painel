CREATE TABLE public.store_support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  store_slug text NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('pt-BR', 'en', 'es')),
  access_token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'closed')),
  initial_message text NOT NULL CHECK (char_length(initial_message) BETWEEN 1 AND 4000),
  last_message text NOT NULL CHECK (char_length(last_message) BETWEEN 1 AND 4000),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX store_support_tickets_owner_updated_idx
  ON public.store_support_tickets (owner_id, updated_at DESC);

CREATE TABLE public.store_support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.store_support_tickets(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('customer', 'admin')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX store_support_messages_ticket_created_idx
  ON public.store_support_messages (ticket_id, created_at);

ALTER TABLE public.store_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_support_messages ENABLE ROW LEVEL SECURITY;
