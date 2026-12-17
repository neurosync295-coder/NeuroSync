-- ==============================================================================
-- NeuroSync Password Reset & Session Invalidation Security
-- Creates:
--   1. Table to track invalidated auth events (session revocation)
--   2. Trigger to invalidate sessions on password change
--   3. Helper function to check if a session is valid
-- ==============================================================================

-- 1. Session validation table - stores auth event timestamps per user
CREATE TABLE IF NOT EXISTS public.auth_events (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  password_changed_at TIMESTAMPTZ,
  email_changed_at TIMESTAMPTZ,
  session_revoked_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_events_revoked ON public.auth_events(session_revoked_at);

-- Enable RLS on auth_events
ALTER TABLE public.auth_events ENABLE ROW LEVEL SECURITY;

-- 2. Function to invalidate all sessions for a user
CREATE OR REPLACE FUNCTION public.invalidate_user_sessions(p_user_id UUID, p_reason TEXT DEFAULT 'password_change')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Update the auth_events table
  INSERT INTO public.auth_events (user_id, password_changed_at, session_revoked_at)
  VALUES (p_user_id, now(), now())
  ON CONFLICT (user_id) DO UPDATE
  SET password_changed_at = COALESCE(auth_events.password_changed_at, now()),
      session_revoked_at = now(),
      created_at = now();

  RAISE NOTICE 'Invalidated sessions for user %: %', p_user_id, p_reason;
END;
$$;

REVOKE ALL ON FUNCTION public.invalidate_user_sessions(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invalidate_user_sessions(UUID, TEXT) TO service_role;

-- 3. Trigger function to detect password changes
CREATE OR REPLACE FUNCTION public.detect_password_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Check if password was changed (encrypted_password column)
  IF TG_OP = 'UPDATE' AND NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password THEN
    PERFORM public.invalidate_user_sessions(NEW.id, 'password_change');
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Create trigger on auth.users to detect password changes
DROP TRIGGER IF EXISTS tr_detect_password_change ON auth.users;
CREATE TRIGGER tr_detect_password_change
  AFTER UPDATE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.detect_password_change();

-- 5. Add helper function for clients to check session validity before critical actions
CREATE OR REPLACE FUNCTION public.is_session_valid(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_last_session_start TIMESTAMPTZ;
BEGIN
  -- Get the latest session start time from focus_sessions or use auth table
  SELECT MAX(start_time) INTO v_last_session_start
  FROM public.focus_sessions
  WHERE user_id = p_user_id;

  -- If no sessions, assume valid (no active sessions to invalidate)
  IF v_last_session_start IS NULL THEN
    RETURN TRUE;
  END IF;

  -- Check if there was a newer password change event
  RETURN EXISTS (
    SELECT 1 FROM public.auth_events
    WHERE user_id = p_user_id
    AND password_changed_at > v_last_session_start
  ) = FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.is_session_valid(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_session_valid(UUID) TO authenticated;

-- ==============================================================================
-- USAGE:
--   1. When running seed script for DEMO only: Set app.seed_demo = 'true' as a Postgres setting
--      SELECT set_config('app.seed_demo', 'true', false);
--      \i supabase/seed_exemplar_users.sql
--
--   2. For regular deployments: Leave app.seed_demo unset or set to 'false'
--      SELECT set_config('app.seed_demo', 'false', false);
--      \i supabase/seed_exemplar_users.sql
--
--   3. Sessions will automatically be invalidated if password changes
-- ==============================================================================