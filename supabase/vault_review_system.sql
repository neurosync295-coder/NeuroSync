-- ==============================================================================
-- NeuroSync Gemini 3-Way Hybrid PDF Reviewing System Migration (Idempotent)
-- Features:
--   1. Adds AI review & audit trail columns on public.study_materials
--   2. Restricts study_materials moderation (SELECT pending/rejected, UPDATE, DELETE)
--      strictly to Admin role (public.is_admin())
--   3. Restricts study-materials Storage management strictly to Admin role
--      (students may only insert into <auth.uid()>/...)
--   4. Hardens admin_award_points() to Admin or service_role
-- ==============================================================================

-- 1. Add AI verification & moderation audit columns
ALTER TABLE public.study_materials
  ADD COLUMN IF NOT EXISTS ai_verdict TEXT,
  ADD COLUMN IF NOT EXISTS ai_confidence INTEGER,
  ADD COLUMN IF NOT EXISTS ai_summary TEXT,
  ADD COLUMN IF NOT EXISTS ai_report JSONB,
  ADD COLUMN IF NOT EXISTS target_folder TEXT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE public.study_materials
  DROP CONSTRAINT IF EXISTS chk_study_materials_ai_confidence;
ALTER TABLE public.study_materials
  ADD CONSTRAINT chk_study_materials_ai_confidence
  CHECK (ai_confidence IS NULL OR (ai_confidence >= 0 AND ai_confidence <= 100));

ALTER TABLE public.study_materials
  DROP CONSTRAINT IF EXISTS chk_study_materials_ai_verdict;
ALTER TABLE public.study_materials
  ADD CONSTRAINT chk_study_materials_ai_verdict
  CHECK (ai_verdict IS NULL OR ai_verdict IN ('pass', 'needs_review', 'decline', 'error', 'pending'));

CREATE INDEX IF NOT EXISTS idx_study_materials_status_created
  ON public.study_materials (status, created_at DESC);


-- 2. Enforce Admin-only moderation on public.study_materials
ALTER TABLE public.study_materials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view approved materials" ON public.study_materials;
DROP POLICY IF EXISTS "Users can view own uploaded materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins and Teachers have full SELECT on study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins have full SELECT on study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Authenticated users can upload study materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins and Teachers can UPDATE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Only admins can UPDATE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Only admins can DELETE study_materials" ON public.study_materials;

CREATE POLICY "Public can view approved materials"
  ON public.study_materials FOR SELECT
  USING (status = 'approved');

CREATE POLICY "Users can view own uploaded materials"
  ON public.study_materials FOR SELECT TO authenticated
  USING (auth.uid() = uploader_id);

CREATE POLICY "Admins have full SELECT on study_materials"
  ON public.study_materials FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE POLICY "Authenticated users can upload study materials"
  ON public.study_materials FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = uploader_id
    AND COALESCE(status, 'pending') = 'pending'
    AND COALESCE(approval_status, 'pending') = 'pending'
    AND ai_verdict IS NULL
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

CREATE POLICY "Only admins can UPDATE study_materials"
  ON public.study_materials FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Only admins can DELETE study_materials"
  ON public.study_materials FOR DELETE TO authenticated
  USING (public.is_admin());


-- 3. Enforce Admin-only storage moderation on study-materials bucket
DROP POLICY IF EXISTS "Staff can manage study-materials storage" ON storage.objects;
DROP POLICY IF EXISTS "Admins can manage study-materials storage" ON storage.objects;
DROP POLICY IF EXISTS "Students can upload own pending study-materials" ON storage.objects;

CREATE POLICY "Admins can manage study-materials storage"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (bucket_id = 'study-materials' AND public.is_admin())
  WITH CHECK (bucket_id = 'study-materials' AND public.is_admin());

CREATE POLICY "Students can upload own pending study-materials"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'study-materials'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );


-- 4. Restrict admin_award_points() to Admins (or service_role Edge Functions)
CREATE OR REPLACE FUNCTION public.admin_award_points(target_user_id UUID, xp_amount INTEGER)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  new_points INTEGER;
  new_level INTEGER;
  capped_xp INTEGER;
BEGIN
  IF current_setting('role', true) NOT IN ('postgres', 'service_role')
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only administrators can award approval XP.';
  END IF;

  IF target_user_id IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Invalid target user');
  END IF;

  capped_xp := LEAST(GREATEST(COALESCE(xp_amount, 0), 1), 200);

  INSERT INTO public.rewards (user_id, total_points, avatar_level)
  VALUES (target_user_id, capped_xp, 1)
  ON CONFLICT (user_id) DO UPDATE
  SET total_points = rewards.total_points + capped_xp,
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

  UPDATE public.rewards SET avatar_level = new_level WHERE user_id = target_user_id;

  RETURN json_build_object(
    'success', true,
    'pointsAdded', capped_xp,
    'totalPoints', new_points,
    'level', new_level
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_award_points(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_award_points(UUID, INTEGER) TO authenticated;
