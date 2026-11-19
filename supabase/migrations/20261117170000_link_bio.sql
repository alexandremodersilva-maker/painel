CREATE TABLE IF NOT EXISTS public.link_bios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$'),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 48),
  subtitle text NOT NULL DEFAULT '' CHECK (length(subtitle) <= 80),
  bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 300),
  photo_path text,
  is_online boolean NOT NULL DEFAULT true,
  theme text NOT NULL DEFAULT 'rose'
    CHECK (theme IN ('rose', 'violet', 'ocean', 'emerald', 'sunset', 'midnight')),
  accent_color text NOT NULL DEFAULT '#ec4899'
    CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  button_style text NOT NULL DEFAULT 'solid'
    CHECK (button_style IN ('solid', 'soft', 'outline', 'glass')),
  social_links jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(social_links) = 'array' AND jsonb_array_length(social_links) <= 12),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT link_bios_photo_owner_path_check CHECK (
    photo_path IS NULL OR photo_path LIKE owner_id::text || '/link-bio/' || bot_id::text || '/%'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS link_bios_slug_lower_key ON public.link_bios (lower(slug));
CREATE INDEX IF NOT EXISTS link_bios_owner_bot_idx ON public.link_bios (owner_id, bot_id);

ALTER TABLE public.link_bios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.link_bios FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.link_bios TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_link_bio_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  account_count integer;
  bot_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.owner_id::text, 0));

  IF NOT EXISTS (
    SELECT 1 FROM public.bots
    WHERE id = NEW.bot_id AND owner_id = NEW.owner_id
  ) THEN
    RAISE EXCEPTION 'Esse bot não pertence à sua conta.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT count(*) INTO account_count
  FROM public.link_bios
  WHERE owner_id = NEW.owner_id;
  IF account_count >= 5 THEN
    RAISE EXCEPTION 'Sua conta pode ter até 5 Link Bios.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT count(*) INTO bot_count
  FROM public.link_bios
  WHERE owner_id = NEW.owner_id AND bot_id = NEW.bot_id;
  IF bot_count >= 2 THEN
    RAISE EXCEPTION 'Cada bot pode ter até 2 Link Bios.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_link_bio_limits() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS enforce_link_bio_limits ON public.link_bios;
CREATE TRIGGER enforce_link_bio_limits
  BEFORE INSERT ON public.link_bios
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_link_bio_limits();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'link-bio-media',
  'link-bio-media',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "public link bio photos read" ON storage.objects;
CREATE POLICY "public link bio photos read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'link-bio-media');

DROP POLICY IF EXISTS "owners upload link bio photos" ON storage.objects;
CREATE POLICY "owners upload link bio photos" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'link-bio-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "owners delete link bio photos" ON storage.objects;
CREATE POLICY "owners delete link bio photos" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'link-bio-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
