-- ==============================================================================
-- NeuroSync Server-Side Rate Limiter Schema
-- Tracks attempts in the database with sliding windows and IP/JWT/account keys.
-- ==============================================================================

-- 1. Create table for persistent attempt tracking
CREATE TABLE IF NOT EXISTS public.rate_limits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Index for sliding-window lookups
CREATE INDEX IF NOT EXISTS idx_rate_limits_key_created ON public.rate_limits (key, created_at DESC);

-- Enable RLS (Service role can read/write; public cannot inspect other users' rate limits)
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role full access on rate_limits"
    ON public.rate_limits
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

-- 3. Atomic stored procedure for checking and recording rate limits
CREATE OR REPLACE FUNCTION public.check_rate_limit(
    p_key TEXT,
    p_max_attempts INT,
    p_window_seconds INT
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_cutoff TIMESTAMPTZ := now() - (p_window_seconds || ' seconds')::interval;
    v_count INT;
    v_oldest TIMESTAMPTZ;
    v_retry_after_sec INT := 0;
BEGIN
    -- Purge stale attempts for this key to keep table size bounded
    DELETE FROM public.rate_limits
    WHERE key = p_key AND created_at <= v_cutoff;

    -- Count active attempts in the current sliding window
    SELECT count(*), min(created_at)
    INTO v_count, v_oldest
    FROM public.rate_limits
    WHERE key = p_key AND created_at > v_cutoff;

    -- If limit exceeded, return rejection with retry-after
    IF v_count >= p_max_attempts THEN
        v_retry_after_sec := GREATEST(1, EXTRACT(EPOCH FROM (v_oldest + (p_window_seconds || ' seconds')::interval - now()))::int);
        RETURN json_build_object(
            'allowed', false,
            'retry_after_sec', v_retry_after_sec,
            'remaining', 0,
            'message', 'Too many requests. Please wait ' || v_retry_after_sec || ' seconds.'
        );
    END IF;

    -- Record current attempt
    INSERT INTO public.rate_limits (key, created_at) VALUES (p_key, now());

    RETURN json_build_object(
        'allowed', true,
        'retry_after_sec', 0,
        'remaining', p_max_attempts - v_count - 1,
        'message', ''
    );
END;
$$;

-- 4. Periodic cleanup helper
CREATE OR REPLACE FUNCTION public.cleanup_stale_rate_limits()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    DELETE FROM public.rate_limits WHERE created_at < now() - INTERVAL '1 hour';
END;
$$;

-- Restrict direct RPC execution to service_role only
REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.cleanup_stale_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_rate_limits() TO service_role;
