-- ==============================================================================
-- NeuroSync Public Platform Stats RPC (Auth Page Realtime Highlights)
-- Run in Supabase SQL Editor. Idempotent migration.
-- Exposes only aggregate counts/averages to anon & authenticated without PII.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_public_platform_stats()
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active_users BIGINT := 0;
  v_avg_rating NUMERIC(3, 1) := NULL;
  v_rating_count BIGINT := 0;
BEGIN
  SELECT COUNT(*)::BIGINT
  INTO v_active_users
  FROM public.profiles;

  SELECT
    ROUND(AVG(rating)::numeric, 1),
    COUNT(*)::BIGINT
  INTO v_avg_rating, v_rating_count
  FROM public.feedback
  WHERE rating BETWEEN 1 AND 5;

  RETURN json_build_object(
    'active_users', COALESCE(v_active_users, 0),
    'avg_rating', v_avg_rating,
    'rating_count', COALESCE(v_rating_count, 0),
    'updated_at', timezone('utc'::text, now())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_stats() TO anon, authenticated;
