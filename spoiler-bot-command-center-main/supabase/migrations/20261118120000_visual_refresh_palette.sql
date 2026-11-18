ALTER TABLE public.site_settings
  ALTER COLUMN brand_primary SET DEFAULT '#d43d59',
  ALTER COLUMN brand_accent SET DEFAULT '#f16a7d';

UPDATE public.site_settings
SET brand_primary = '#d43d59',
    brand_accent = '#f16a7d'
WHERE (brand_primary = '#68d5b3' AND brand_accent = '#e89bb6')
   OR (brand_primary = '#7457f6' AND brand_accent = '#ff805f');
