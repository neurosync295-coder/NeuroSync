-- ==============================================================================
-- NeuroSync Website Access Telemetry (Slide 4: Poisson Habit & Correlation Model)
-- Run in Supabase SQL Editor. Idempotent migration.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.site_access_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    accessed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    page TEXT NOT NULL DEFAULT '/html/dashboard.html'
);

CREATE INDEX IF NOT EXISTS idx_site_access_logs_user_time
    ON public.site_access_logs (user_id, accessed_at DESC);

ALTER TABLE public.site_access_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own access logs" ON public.site_access_logs;
CREATE POLICY "Users can view own access logs"
    ON public.site_access_logs
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own access logs" ON public.site_access_logs;
CREATE POLICY "Users can insert own access logs"
    ON public.site_access_logs
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.site_access_logs FROM anon;
GRANT SELECT, INSERT ON public.site_access_logs TO authenticated;
