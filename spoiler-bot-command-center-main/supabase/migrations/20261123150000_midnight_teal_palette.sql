ALTER TABLE public.site_settings
  ALTER COLUMN brand_primary SET DEFAULT '#46D6C7',
  ALTER COLUMN brand_accent SET DEFAULT '#8B7CFF';

UPDATE public.site_settings
SET brand_primary = '#46D6C7',
    brand_accent = '#8B7CFF'
WHERE brand_primary = '#d43d59'
  AND brand_accent = '#f16a7d';
