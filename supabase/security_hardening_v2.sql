-- ==============================================================================
-- NeuroSync Security Hardening Migration v2 (Idempotent)
-- Addresses:
--   - H1: Arbitrary XP inflation via add_points()
--   - H2: Client-forged focus_sessions completion & duration tampering
--   - H3: Conflicting study_materials RLS policy names & status enforcement
--   - H4: Study-materials bucket MIME/size limits & URL domain constraints
--   - M1: Public EXECUTE on check_rate_limit() / cleanup_stale_rate_limits()
--   - M3: Self-challenge & cross-user notification spoofing via challenges RLS
--   - L4: Unauthenticated feedback INSERT policy
-- ==============================================================================

-- 1. Lock down rate-limiting RPCs strictly to service_role (M1)
REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.cleanup_stale_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_rate_limits() TO service_role;


-- 2. Harden focus_sessions against forged completion / duration tampering (H2)
ALTER TABLE public.focus_sessions
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS xp_awarded BOOLEAN DEFAULT false;

CREATE OR REPLACE FUNCTION public.protect_focus_session_completion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF current_setting('role', true) IN ('postgres', 'service_role')
     OR current_setting('neurosync.internal_rpc', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.completed := false;
    NEW.duration_minutes := 0;
    NEW.completed_at := NULL;
    NEW.xp_awarded := false;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.completed IS DISTINCT FROM OLD.completed
       OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       OR NEW.xp_awarded IS DISTINCT FROM OLD.xp_awarded
       OR NEW.start_time IS DISTINCT FROM OLD.start_time
       OR NEW.target_duration_minutes IS DISTINCT FROM OLD.target_duration_minutes THEN
      RAISE EXCEPTION 'Focus session completion and timing are server-controlled.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_protect_focus_session_completion ON public.focus_sessions;
CREATE TRIGGER tr_protect_focus_session_completion
  BEFORE INSERT OR UPDATE ON public.focus_sessions
  FOR EACH ROW EXECUTE FUNCTION public.protect_focus_session_completion();

CREATE OR REPLACE FUNCTION public.complete_focus_session(session_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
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

  RETURN json_build_object(
    'success', true,
    'session_id', session_id,
    'duration_minutes', v_target_mins
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_focus_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_focus_session(UUID) TO authenticated;


-- 3. Remove arbitrary numeric XP self-inflation in add_points() & verify DB backing (H1)
CREATE OR REPLACE FUNCTION public.add_points(activity_type TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  points_to_add INTEGER := 0;
  new_points INTEGER;
  new_level INTEGER;
  user_uuid UUID := auth.uid();
  v_focus_rec RECORD;
  v_rl JSON;
BEGIN
  IF user_uuid IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Not authenticated');
  END IF;

  IF activity_type = 'mood' THEN
    -- Require an actual mood entry logged in the last 2 minutes and enforce rate limit
    IF NOT EXISTS (
      SELECT 1 FROM public.moods
      WHERE user_id = user_uuid AND timestamp >= now() - INTERVAL '2 minutes'
    ) THEN
      RETURN json_build_object('success', false, 'message', 'No recent mood log found.');
    END IF;
    v_rl := public.check_rate_limit('xp_mood_' || user_uuid::text, 3, 300);
    IF COALESCE((v_rl->>'allowed')::boolean, false) = false THEN
      RETURN json_build_object('success', false, 'message', COALESCE(v_rl->>'message', 'XP cooldown active.'));
    END IF;
    points_to_add := 2;

  ELSIF activity_type = 'feedback' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.feedback
      WHERE user_id = user_uuid AND created_at >= now() - INTERVAL '2 minutes'
    ) THEN
      RETURN json_build_object('success', false, 'message', 'No recent feedback submission found.');
    END IF;
    v_rl := public.check_rate_limit('xp_feedback_' || user_uuid::text, 3, 3600);
    IF COALESCE((v_rl->>'allowed')::boolean, false) = false THEN
      RETURN json_build_object('success', false, 'message', COALESCE(v_rl->>'message', 'XP cooldown active.'));
    END IF;
    points_to_add := 1;

  ELSIF activity_type IN ('focus', 'focus_15', 'focus_25', 'focus_30', 'focus_45', 'focus_60') THEN
    SELECT id, duration_minutes INTO v_focus_rec
    FROM public.focus_sessions
    WHERE user_id = user_uuid
      AND completed = true
      AND COALESCE(xp_awarded, false) = false
    ORDER BY COALESCE(completed_at, start_time) DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN json_build_object('success', false, 'message', 'No unrewarded completed focus session found.');
    END IF;

    PERFORM set_config('neurosync.internal_rpc', 'true', true);
    UPDATE public.focus_sessions SET xp_awarded = true WHERE id = v_focus_rec.id;

    points_to_add := LEAST(GREATEST(COALESCE(v_focus_rec.duration_minutes, 1), 1), 120);

  ELSE
    RETURN json_build_object('success', false, 'message', 'Invalid activity type.');
  END IF;

  INSERT INTO public.rewards (user_id, total_points, avatar_level)
  VALUES (user_uuid, points_to_add, 1)
  ON CONFLICT (user_id) DO UPDATE
  SET total_points = rewards.total_points + points_to_add,
      last_earned_at = now()
  RETURNING total_points INTO new_points;

  IF new_points < 50 THEN new_level := 1;
  ELSIF new_points < 150 THEN new_level := 2;
  ELSIF new_points < 350 THEN new_level := 3;
  ELSIF new_points < 600 THEN new_level := 4;
  ELSIF new_points < 1000 THEN new_level := 5;
  ELSIF new_points < 1500 THEN new_level := 6;
  ELSE new_level := 7;
  END IF;

  UPDATE public.rewards SET avatar_level = new_level WHERE user_id = user_uuid;

  RETURN json_build_object(
    'success', true,
    'points_added', points_to_add,
    'total_points', new_points,
    'level', new_level
  );
END;
$$;

REVOKE ALL ON FUNCTION public.add_points(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_points(TEXT) TO authenticated;


-- 4. Eliminate conflicting study_materials RLS policies & lock upload status/URLs (H3, H4)
ALTER TABLE public.study_materials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public select on approved" ON public.study_materials;
DROP POLICY IF EXISTS "Anyone can view approved materials" ON public.study_materials;
DROP POLICY IF EXISTS "Allow authenticated insert" ON public.study_materials;
DROP POLICY IF EXISTS "Allow update for owners or admins" ON public.study_materials;
DROP POLICY IF EXISTS "Allow delete for owners or admins" ON public.study_materials;
DROP POLICY IF EXISTS "Public can view approved materials" ON public.study_materials;
DROP POLICY IF EXISTS "Users can view own uploaded materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins have full SELECT on study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins and Teachers have full SELECT on study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Authenticated users can upload study materials" ON public.study_materials;
DROP POLICY IF EXISTS "Only admins can UPDATE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins and Teachers can UPDATE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Only admins can DELETE study_materials" ON public.study_materials;

CREATE POLICY "Public can view approved materials"
  ON public.study_materials FOR SELECT
  USING (status = 'approved');

CREATE POLICY "Users can view own uploaded materials"
  ON public.study_materials FOR SELECT TO authenticated
  USING (auth.uid() = uploader_id);

CREATE POLICY "Admins and Teachers have full SELECT on study_materials"
  ON public.study_materials FOR SELECT TO authenticated
  USING (public.is_teacher_or_admin());

CREATE POLICY "Authenticated users can upload study materials"
  ON public.study_materials FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = uploader_id
    AND COALESCE(status, 'pending') = 'pending'
    AND COALESCE(approval_status, 'pending') = 'pending'
  );

CREATE POLICY "Admins and Teachers can UPDATE study_materials"
  ON public.study_materials FOR UPDATE TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

CREATE POLICY "Only admins can DELETE study_materials"
  ON public.study_materials FOR DELETE TO authenticated
  USING (public.is_admin());

REVOKE INSERT, UPDATE, DELETE ON public.study_materials FROM anon;

-- Enforce pinned Supabase storage URLs at DB layer (H4)
ALTER TABLE public.study_materials
  DROP CONSTRAINT IF EXISTS chk_study_materials_file_url_host;
ALTER TABLE public.study_materials
  ADD CONSTRAINT chk_study_materials_file_url_host
  CHECK (
    file_url IS NULL
    OR file_url ~ '^https://wpluzesjitwmklpwvqlv\.supabase\.co/storage/v1/object/public/study-materials/'
  ) NOT VALID;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS chk_profiles_photo_url_host;
ALTER TABLE public.profiles
  ADD CONSTRAINT chk_profiles_photo_url_host
  CHECK (
    photo_url IS NULL
    OR photo_url = ''
    OR photo_url ~ '^https://wpluzesjitwmklpwvqlv\.supabase\.co/storage/v1/object/public/profile-photos/'
    OR photo_url ~* '^https://[a-z0-9-]+\.googleusercontent\.com/'
  ) NOT VALID;

-- Lock down study-materials storage bucket MIME & file size (H4)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'study-materials',
  'study-materials',
  true,
  10485760,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Authenticated users can upload own study-materials" ON storage.objects;
CREATE POLICY "Authenticated users can upload own study-materials"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'study-materials'
    AND split_part(name, '/', 1) = auth.uid()::text
  );


-- 5. Restrict challenges INSERT to accepted friends & block self-challenges + notification spoofing (M3)
DROP POLICY IF EXISTS "Users can create challenges" ON public.challenges;
CREATE POLICY "Users can create challenges"
  ON public.challenges FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = creator_id
    AND creator_id <> competitor_id
    AND status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE f.status = 'accepted'
        AND (
          (f.sender_id = auth.uid() AND f.receiver_id = competitor_id)
          OR (f.receiver_id = auth.uid() AND f.sender_id = competitor_id)
        )
    )
  );

DROP POLICY IF EXISTS "Notifications: valid relational or staff insert" ON public.notifications;
CREATE POLICY "Notifications: valid relational or staff insert"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR public.is_teacher_or_admin()
    OR EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE (f.sender_id = auth.uid() AND f.receiver_id = user_id)
         OR (f.receiver_id = auth.uid() AND f.sender_id = user_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.challenges c
      JOIN public.friendships f
        ON f.status = 'accepted'
       AND (
         (f.sender_id = auth.uid() AND f.receiver_id = user_id)
         OR (f.receiver_id = auth.uid() AND f.sender_id = user_id)
       )
      WHERE (c.creator_id = auth.uid() AND c.competitor_id = user_id)
         OR (c.competitor_id = auth.uid() AND c.creator_id = user_id)
    )
  );


-- 6. Require authentication for feedback INSERT (L4)
DROP POLICY IF EXISTS "Anyone can submit feedback" ON public.feedback;
DROP POLICY IF EXISTS "Users can submit feedback" ON public.feedback;
DROP POLICY IF EXISTS "Admins can manage all feedback" ON public.feedback;

CREATE POLICY "Authenticated users can submit own feedback"
  ON public.feedback FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.feedback FROM anon;
