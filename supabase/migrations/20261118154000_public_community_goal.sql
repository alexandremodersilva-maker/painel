ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS community_goal integer NOT NULL DEFAULT 1000;

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_community_goal_check;

ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_community_goal_check
    CHECK (community_goal BETWEEN 1 AND 1000000);
