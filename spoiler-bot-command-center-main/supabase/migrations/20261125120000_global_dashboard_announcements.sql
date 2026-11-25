CREATE TABLE IF NOT EXISTS public.site_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
  link_url text CHECK (link_url IS NULL OR link_url ~* '^https?://'),
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT published OR published_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS site_announcements_published_idx
  ON public.site_announcements (published_at DESC)
  WHERE published = true;

ALTER TABLE public.site_announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_announcements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.site_announcements TO anon, authenticated;
GRANT ALL ON TABLE public.site_announcements TO service_role;

DROP POLICY IF EXISTS "published site announcements are public" ON public.site_announcements;
CREATE POLICY "published site announcements are public"
  ON public.site_announcements
  FOR SELECT
  TO anon, authenticated
  USING (published = true);
