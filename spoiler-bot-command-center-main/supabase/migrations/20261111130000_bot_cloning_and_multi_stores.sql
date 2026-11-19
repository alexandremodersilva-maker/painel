UPDATE public.plans AS plan
SET
  all_bots = false,
  bot_ids = COALESCE(
    (
      SELECT array_agg(DISTINCT chat.bot_id)
      FROM public.telegram_chats AS chat
      JOIN public.bots AS bot ON bot.id = chat.bot_id
      WHERE chat.chat_id = plan.chat_id
        AND bot.owner_id = plan.owner_id
    ),
    (
      SELECT array_agg(bot.id)
      FROM public.bots AS bot
      WHERE bot.owner_id = plan.owner_id
    ),
    ARRAY[]::uuid[]
  )
WHERE plan.all_bots = true
  AND plan.owner_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.owner_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bot_id uuid REFERENCES public.bots(id) ON DELETE SET NULL,
  store_slug text NOT NULL,
  store_enabled boolean NOT NULL DEFAULT false,
  store_telegram_contact text,
  store_theme text NOT NULL DEFAULT 'tiger',
  store_background_image text,
  store_preview_video text,
  store_locale text NOT NULL DEFAULT 'pt-BR'
    CHECK (store_locale IN ('pt-BR', 'en')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS owner_stores_slug_key
  ON public.owner_stores (lower(store_slug));
CREATE INDEX IF NOT EXISTS owner_stores_owner_idx
  ON public.owner_stores (owner_id, created_at);

INSERT INTO public.owner_stores (
  owner_id,
  bot_id,
  store_slug,
  store_enabled,
  store_telegram_contact,
  store_theme,
  store_background_image,
  store_preview_video,
  store_locale
)
SELECT
  settings.owner_id,
  (
    SELECT bot.id
    FROM public.bots AS bot
    WHERE bot.owner_id = settings.owner_id
    ORDER BY (
      SELECT count(*)
      FROM public.plans AS plan
      WHERE plan.owner_id = settings.owner_id
        AND bot.id = ANY(plan.bot_ids)
    ) DESC, bot.created_at
    LIMIT 1
  ),
  settings.store_slug,
  settings.store_enabled,
  settings.store_telegram_contact,
  settings.store_theme,
  settings.store_background_image,
  settings.store_preview_video,
  settings.store_locale
FROM public.owner_settings AS settings
WHERE settings.store_slug IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE public.owner_stores ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.owner_stores TO authenticated;
GRANT ALL ON public.owner_stores TO service_role;

DROP POLICY IF EXISTS "owners manage their stores" ON public.owner_stores;
CREATE POLICY "owners manage their stores" ON public.owner_stores
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND (bot_id IS NULL OR public.owns_bot(bot_id))
  );
