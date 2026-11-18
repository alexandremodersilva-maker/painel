ALTER TABLE public.site_settings
  ALTER COLUMN brand_primary SET DEFAULT '#7457f6',
  ALTER COLUMN brand_accent SET DEFAULT '#ff805f';

UPDATE public.site_settings
SET brand_primary = '#7457f6',
    brand_accent = '#ff805f'
WHERE brand_primary = '#68d5b3'
  AND brand_accent = '#e89bb6';
