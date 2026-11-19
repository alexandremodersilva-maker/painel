DROP FUNCTION IF EXISTS public.get_global_seller_ranking(integer);

CREATE FUNCTION public.get_global_seller_ranking(_limit integer DEFAULT 100)
RETURNS TABLE (
  ranking_position bigint,
  username text,
  display_name text,
  approved_sales bigint,
  revenue_brl_cents bigint,
  revenue_usd_minor bigint,
  revenue_eur_minor bigint,
  total_sellers bigint,
  all_approved_sales bigint,
  all_revenue_brl_cents bigint,
  all_revenue_usd_minor bigint,
  all_revenue_eur_minor bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH seller_sales AS (
    SELECT
      t.owner_id,
      count(*)::bigint AS approved_sales,
      coalesce(
        sum(t.amount_cents) FILTER (
          WHERE coalesce(t.payment_currency, 'BRL') NOT IN ('USD', 'EUR')
        ),
        0
      )::bigint AS revenue_brl_cents,
      coalesce(sum(t.provider_amount_minor) FILTER (WHERE t.payment_currency = 'USD'), 0)::bigint
        AS revenue_usd_minor,
      coalesce(sum(t.provider_amount_minor) FILTER (WHERE t.payment_currency = 'EUR'), 0)::bigint
        AS revenue_eur_minor
    FROM public.transactions AS t
    WHERE t.kind = 'sale' AND t.status = 'paid' AND t.owner_id IS NOT NULL
    GROUP BY t.owner_id
  ),
  visible_sellers AS (
    SELECT
      p.username,
      coalesce(nullif(p.display_name, ''), p.username) AS display_name,
      s.approved_sales,
      s.revenue_brl_cents,
      s.revenue_usd_minor,
      s.revenue_eur_minor
    FROM seller_sales AS s
    JOIN public.profiles AS p ON p.id = s.owner_id
    WHERE nullif(p.username, '') IS NOT NULL
  ),
  ranked AS (
    SELECT
      row_number() OVER (ORDER BY approved_sales DESC, username) AS ranking_position,
      username,
      display_name,
      approved_sales,
      revenue_brl_cents,
      revenue_usd_minor,
      revenue_eur_minor
    FROM visible_sellers
  ),
  totals AS (
    SELECT
      count(*)::bigint AS total_sellers,
      coalesce(sum(approved_sales), 0)::bigint AS all_approved_sales,
      coalesce(sum(revenue_brl_cents), 0)::bigint AS all_revenue_brl_cents,
      coalesce(sum(revenue_usd_minor), 0)::bigint AS all_revenue_usd_minor,
      coalesce(sum(revenue_eur_minor), 0)::bigint AS all_revenue_eur_minor
    FROM visible_sellers
  )
  SELECT
    r.ranking_position,
    r.username,
    r.display_name,
    r.approved_sales,
    r.revenue_brl_cents,
    r.revenue_usd_minor,
    r.revenue_eur_minor,
    totals.total_sellers,
    totals.all_approved_sales,
    totals.all_revenue_brl_cents,
    totals.all_revenue_usd_minor,
    totals.all_revenue_eur_minor
  FROM totals
  LEFT JOIN LATERAL (
    SELECT ranked.*
    FROM ranked
    ORDER BY ranked.ranking_position
    LIMIT greatest(1, least(coalesce(_limit, 100), 100))
  ) AS r ON true
  ORDER BY r.ranking_position NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.get_global_seller_ranking(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_global_seller_ranking(integer) TO authenticated;
