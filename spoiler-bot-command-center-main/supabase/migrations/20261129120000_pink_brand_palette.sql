ALTER TABLE public.site_settings
  ALTER COLUMN brand_primary SET DEFAULT '#D11B79',
  ALTER COLUMN brand_accent SET DEFAULT '#F472B6';

UPDATE public.site_settings
SET brand_primary = '#D11B79',
    brand_accent = '#F472B6'
WHERE (brand_primary = '#d43d59' AND brand_accent = '#f16a7d')
   OR (brand_primary = '#4ADE80' AND brand_accent = '#86EFAC');
