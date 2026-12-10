-- ==============================================================================
-- NeuroSync Focus Shield & Shared Focus Goal Migration (Idempotent)
-- Features:
--   1. Stores optional session goal on public.focus_sessions
--   2. Creates public.user_focus_status for live friend-visible focus state
--   3. Enforces friend-only SELECT RLS + owner-only write RLS
--   4. Blocks incoming chat_messages & chat notifications while Focus Shield is active
--   5. Clears user_focus_status automatically inside complete_focus_session()
-- ==============================================================================

-- 1. Add goal column to historical focus_sessions
ALTER TABLE public.focus_sessions
  ADD COLUMN IF NOT EXISTS goal TEXT;

ALTER TABLE public.focus_sessions
  DROP CONSTRAINT IF EXISTS chk_focus_sessions_goal_len;

ALTER TABLE public.focus_sessions
  ADD CONSTRAINT chk_focus_sessions_goal_len
  CHECK (goal IS NULL OR char_length(btrim(goal)) <= 120);


-- 2. Live friend-visible active focus state
CREATE TABLE IF NOT EXISTS public.user_focus_status (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.focus_sessions(id) ON DELETE SET NULL,
  goal TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_paused BOOLEAN NOT NULL DEFAULT false,
  planned_end_at TIMESTAMPTZ NOT NULL,
  remaining_seconds INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_user_focus_status_goal_len
    CHECK (char_length(btrim(goal)) BETWEEN 1 AND 120),
  CONSTRAINT chk_user_focus_status_remaining_nonneg
    CHECK (remaining_seconds IS NULL OR (remaining_seconds >= 0 AND remaining_seconds <= 86400))
);

CREATE INDEX IF NOT EXISTS idx_user_focus_status_active_end
  ON public.user_focus_status (user_id, is_active, is_paused, planned_end_at);

ALTER TABLE public.user_focus_status ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_focus_status FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_focus_status TO authenticated;

DROP POLICY IF EXISTS "Focus status: owner or accepted friend select" ON public.user_focus_status;
CREATE POLICY "Focus status: owner or accepted friend select"
  ON public.user_focus_status
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1
      FROM public.friendships f
      WHERE f.status = 'accepted'
        AND (
          (f.sender_id = auth.uid() AND f.receiver_id = user_focus_status.user_id)
          OR (f.receiver_id = auth.uid() AND f.sender_id = user_focus_status.user_id)
        )
    )
  );

DROP POLICY IF EXISTS "Focus status: owner insert" ON public.user_focus_status;
CREATE POLICY "Focus status: owner insert"
  ON public.user_focus_status
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Focus status: owner update" ON public.user_focus_status;
CREATE POLICY "Focus status: owner update"
  ON public.user_focus_status
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Focus status: owner delete" ON public.user_focus_status;
CREATE POLICY "Focus status: owner delete"
  ON public.user_focus_status
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);


-- Ensure Realtime publication tracks user_focus_status (idempotent)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime' AND puballtables = false
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'user_focus_status'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_focus_status;
  END IF;
END
$$;


-- 3. Authoritative server-side Focus Shield check
CREATE OR REPLACE FUNCTION public.is_user_in_focus_shield(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_focus_status ufs
    WHERE ufs.user_id = p_user_id
      AND ufs.is_active = true
      AND (
        (ufs.is_paused = false AND ufs.planned_end_at > now())
        OR (ufs.is_paused = true AND ufs.updated_at > now() - interval '24 hours')
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_user_in_focus_shield(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_user_in_focus_shield(UUID) TO authenticated;


-- 4. Strict DB guard: block chat_messages & chat notifications while Focus Shield is active
CREATE OR REPLACE FUNCTION public.enforce_chat_focus_shield()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.is_user_in_focus_shield(NEW.receiver_id) THEN
    RAISE EXCEPTION 'FOCUS_SHIELD_ACTIVE: Recipient is currently in a focus session.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_enforce_chat_focus_shield ON public.chat_messages;
CREATE TRIGGER tr_enforce_chat_focus_shield
  BEFORE INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_chat_focus_shield();


CREATE OR REPLACE FUNCTION public.enforce_notification_focus_shield()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.type = 'chat' AND public.is_user_in_focus_shield(NEW.user_id) THEN
    RAISE EXCEPTION 'FOCUS_SHIELD_ACTIVE: Recipient chat notifications are paused during focus.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_enforce_notification_focus_shield ON public.notifications;
CREATE TRIGGER tr_enforce_notification_focus_shield
  BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.enforce_notification_focus_shield();


-- 5. Keep complete_focus_session() synchronized by clearing active Focus Shield on completion
CREATE OR REPLACE FUNCTION public.complete_focus_session(session_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec RECORD;
  v_elapsed_sec DOUBLE PRECISION;
  v_required_sec DOUBLE PRECISION;
  v_target_mins INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Authentication required.');
  END IF;

  SELECT * INTO v_rec
  FROM public.focus_sessions
  WHERE id = session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Focus session not found.');
  END IF;

  IF v_rec.user_id <> v_uid THEN
    RETURN json_build_object('success', false, 'message', 'Unauthorized session access.');
  END IF;

  IF COALESCE(v_rec.completed, false) = true THEN
    RETURN json_build_object('success', false, 'message', 'Session already completed.');
  END IF;

  v_target_mins := LEAST(GREATEST(COALESCE(v_rec.target_duration_minutes, 1), 1), 1440);
  v_elapsed_sec := EXTRACT(EPOCH FROM (now() - v_rec.start_time));
  v_required_sec := GREATEST(30.0, FLOOR(v_target_mins * 60.0 * 0.90));

  IF v_elapsed_sec < v_required_sec THEN
    RETURN json_build_object(
      'success', false,
      'message', 'Session duration not yet elapsed.'
    );
  END IF;

  PERFORM set_config('neurosync.internal_rpc', 'true', true);

  UPDATE public.focus_sessions
  SET completed = true,
      duration_minutes = v_target_mins,
      completed_at = now()
  WHERE id = session_id;

  DELETE FROM public.user_focus_status
  WHERE user_id = v_uid;

  RETURN json_build_object(
    'success', true,
    'session_id', session_id,
    'duration_minutes', v_target_mins
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_focus_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_focus_session(UUID) TO authenticated;


-- 6. Server clock RPC for authoritative Present Time & Focus Shield synchronization
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT now();
$$;

REVOKE ALL ON FUNCTION public.get_server_time() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_server_time() TO anon, authenticated;
