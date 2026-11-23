ALTER TABLE public.site_settings
  ALTER COLUMN brand_primary SET DEFAULT '#4ADE80',
  ALTER COLUMN brand_accent SET DEFAULT '#86EFAC';

UPDATE public.site_settings
SET brand_primary = '#4ADE80',
    brand_accent = '#86EFAC'
WHERE (brand_primary = '#46D6C7' AND brand_accent = '#8B7CFF')
   OR (brand_primary = '#d43d59' AND brand_accent = '#f16a7d');
