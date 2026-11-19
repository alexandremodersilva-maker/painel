ALTER TABLE public.bots
  ADD COLUMN IF NOT EXISTS welcome_text_en text,
  ADD COLUMN IF NOT EXISTS welcome_text_es text,
  ADD COLUMN IF NOT EXISTS cta_text_en text,
  ADD COLUMN IF NOT EXISTS cta_text_es text,
  ADD COLUMN IF NOT EXISTS start_help_text_en text,
  ADD COLUMN IF NOT EXISTS start_help_text_es text,
  ADD COLUMN IF NOT EXISTS after_payment_text_en text,
  ADD COLUMN IF NOT EXISTS after_payment_text_es text,
  ADD COLUMN IF NOT EXISTS access_button_text_en text,
  ADD COLUMN IF NOT EXISTS access_button_text_es text,
  ADD COLUMN IF NOT EXISTS featured_button_text_en text,
  ADD COLUMN IF NOT EXISTS featured_button_text_es text;

ALTER TABLE public.telegram_users
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'pt',
  ADD COLUMN IF NOT EXISTS selected_currency text,
  ADD COLUMN IF NOT EXISTS pending_checkout_token uuid,
  ADD COLUMN IF NOT EXISTS pending_plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pending_currency text,
  ADD COLUMN IF NOT EXISTS pending_upsell_id uuid;

ALTER TABLE public.telegram_users
  DROP CONSTRAINT IF EXISTS telegram_users_locale_check,
  ADD CONSTRAINT telegram_users_locale_check CHECK (locale IN ('pt', 'en', 'es')),
  DROP CONSTRAINT IF EXISTS telegram_users_selected_currency_check,
  ADD CONSTRAINT telegram_users_selected_currency_check
    CHECK (selected_currency IS NULL OR selected_currency IN ('BRL', 'USD', 'EUR')),
  DROP CONSTRAINT IF EXISTS telegram_users_pending_currency_check,
  ADD CONSTRAINT telegram_users_pending_currency_check
    CHECK (pending_currency IS NULL OR pending_currency IN ('BRL', 'USD', 'EUR'));

CREATE TABLE IF NOT EXISTS public.bot_upsells (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  name text NOT NULL,
  name_en text,
  name_es text,
  description text,
  description_en text,
  description_es text,
  content text,
  content_en text,
  content_es text,
  price_cents bigint,
  fanvue_price_cents integer,
  lustify_price_cents integer,
  lustify_price_eur_cents integer,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (price_cents IS NULL OR price_cents > 0),
  CHECK (fanvue_price_cents IS NULL OR fanvue_price_cents BETWEEN 300 AND 1000000),
  CHECK (lustify_price_cents IS NULL OR lustify_price_cents BETWEEN 100 AND 70000),
  CHECK (lustify_price_eur_cents IS NULL OR lustify_price_eur_cents BETWEEN 100 AND 70000),
  CHECK (
    price_cents IS NOT NULL OR fanvue_price_cents IS NOT NULL
    OR lustify_price_cents IS NOT NULL OR lustify_price_eur_cents IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS bot_upsells_one_active_per_bot
  ON public.bot_upsells (bot_id)
  WHERE active;
CREATE INDEX IF NOT EXISTS bot_upsells_owner_bot_idx
  ON public.bot_upsells (owner_id, bot_id, active);

ALTER TABLE public.telegram_users
  DROP CONSTRAINT IF EXISTS telegram_users_pending_upsell_id_fkey,
  ADD CONSTRAINT telegram_users_pending_upsell_id_fkey
    FOREIGN KEY (pending_upsell_id) REFERENCES public.bot_upsells(id) ON DELETE SET NULL;

ALTER TABLE public.bot_upsells ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_upsells TO authenticated;
GRANT ALL ON public.bot_upsells TO service_role;
DROP POLICY IF EXISTS "bot owners manage upsells" ON public.bot_upsells;
CREATE POLICY "bot owners manage upsells" ON public.bot_upsells
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() AND public.owns_bot(bot_id))
  WITH CHECK (owner_id = auth.uid() AND public.owns_bot(bot_id));

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS upsell_id uuid REFERENCES public.bot_upsells(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS upsell_price_cents bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS upsell_currency text,
  ADD COLUMN IF NOT EXISTS upsell_name text,
  ADD COLUMN IF NOT EXISTS upsell_content text;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_upsell_currency_check,
  ADD CONSTRAINT transactions_upsell_currency_check
    CHECK (upsell_currency IS NULL OR upsell_currency IN ('BRL', 'USD', 'EUR')),
  DROP CONSTRAINT IF EXISTS transactions_upsell_price_cents_check,
  ADD CONSTRAINT transactions_upsell_price_cents_check CHECK (upsell_price_cents >= 0);
