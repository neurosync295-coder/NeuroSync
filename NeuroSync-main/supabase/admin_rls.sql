-- ==============================================================================
-- NeuroSync Admin Row Level Security (RLS) Policies
-- Tables: public.study_materials, public.feedback
-- Enforces server-side database gating restricted to role = 'Admin'.
-- ==============================================================================

-- 1. Helper functions: check if authenticated caller has Admin or Teacher role in profiles
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'Admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('Teacher', 'Admin')
  );
$$;

-- Grant execution permission on helper functions to authenticated users
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_teacher_or_admin() TO authenticated;

-- ==============================================================================
-- 2. STUDY_MATERIALS TABLE POLICIES
-- ==============================================================================
ALTER TABLE public.study_materials ENABLE ROW LEVEL SECURITY;

-- Drop prior overlapping policies (both canonical and legacy names) if re-running
DROP POLICY IF EXISTS "Public can view approved materials" ON public.study_materials;
DROP POLICY IF EXISTS "Allow public select on approved" ON public.study_materials;
DROP POLICY IF EXISTS "Anyone can view approved materials" ON public.study_materials;
DROP POLICY IF EXISTS "Users can view own uploaded materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins have full SELECT on study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins and Teachers have full SELECT on study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Authenticated users can upload study materials" ON public.study_materials;
DROP POLICY IF EXISTS "Allow authenticated insert" ON public.study_materials;
DROP POLICY IF EXISTS "Only admins can UPDATE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Admins and Teachers can UPDATE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Allow update for owners or admins" ON public.study_materials;
DROP POLICY IF EXISTS "Only admins can DELETE study_materials" ON public.study_materials;
DROP POLICY IF EXISTS "Allow delete for owners or admins" ON public.study_materials;

-- SELECT: Public/Students can only read approved materials
CREATE POLICY "Public can view approved materials"
    ON public.study_materials
    FOR SELECT
    USING (status = 'approved');

-- SELECT: Users can view their own submissions (pending or rejected)
CREATE POLICY "Users can view own uploaded materials"
    ON public.study_materials
    FOR SELECT
    TO authenticated
    USING (auth.uid() = uploader_id);

-- SELECT: Admins and Teachers can view ALL study materials (pending, approved, rejected) (#17)
CREATE POLICY "Admins and Teachers have full SELECT on study_materials"
    ON public.study_materials
    FOR SELECT
    TO authenticated
    USING (public.is_teacher_or_admin());

-- INSERT: Authenticated users can upload pending study materials under their own UID
CREATE POLICY "Authenticated users can upload study materials"
    ON public.study_materials
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = uploader_id
        AND COALESCE(status, 'pending') = 'pending'
        AND COALESCE(approval_status, 'pending') = 'pending'
    );

-- UPDATE: Restricted to users with role IN ('Teacher', 'Admin') (#17)
CREATE POLICY "Admins and Teachers can UPDATE study_materials"
    ON public.study_materials
    FOR UPDATE
    TO authenticated
    USING (public.is_teacher_or_admin())
    WITH CHECK (public.is_teacher_or_admin());

-- DELETE: STRICTLY restricted to users with role = 'Admin'
CREATE POLICY "Only admins can DELETE study_materials"
    ON public.study_materials
    FOR DELETE
    TO authenticated
    USING (public.is_admin());


-- ==============================================================================
-- 3. FEEDBACK TABLE POLICIES
-- ==============================================================================
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

-- Drop prior overlapping policies if re-running
DROP POLICY IF EXISTS "Users can view own feedback" ON public.feedback;
DROP POLICY IF EXISTS "Admins can view all feedback" ON public.feedback;
DROP POLICY IF EXISTS "Anyone can submit feedback" ON public.feedback;
DROP POLICY IF EXISTS "Only admins can UPDATE feedback" ON public.feedback;
DROP POLICY IF EXISTS "Only admins can DELETE feedback" ON public.feedback;

-- SELECT: Normal users can only inspect feedback they personally created
CREATE POLICY "Users can view own feedback"
    ON public.feedback
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

-- SELECT: Admins can view ALL feedback submissions across the platform
CREATE POLICY "Admins can view all feedback"
    ON public.feedback
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

-- INSERT: Authenticated users can submit feedback under their own UID
DROP POLICY IF EXISTS "Authenticated users can submit own feedback" ON public.feedback;
CREATE POLICY "Authenticated users can submit own feedback"
    ON public.feedback
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.feedback FROM anon;

-- UPDATE: STRICTLY restricted to users with role = 'Admin' (e.g. resolveFeedback)
CREATE POLICY "Only admins can UPDATE feedback"
    ON public.feedback
    FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- DELETE: STRICTLY restricted to users with role = 'Admin'
CREATE POLICY "Only admins can DELETE feedback"
    ON public.feedback
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ==============================================================================
-- 4. CATEGORY & CLASS INTEGRITY CONSTRAINTS (#9, #86)
-- ==============================================================================
ALTER TABLE public.study_materials
    DROP CONSTRAINT IF EXISTS chk_study_materials_subject_format;
ALTER TABLE public.study_materials
    ADD CONSTRAINT chk_study_materials_subject_format
    CHECK (subject ~ '^[a-zA-Z0-9\s\-&()]{2,50}$');

ALTER TABLE public.study_materials
    DROP CONSTRAINT IF EXISTS chk_study_materials_class_level;
ALTER TABLE public.study_materials
    ADD CONSTRAINT chk_study_materials_class_level
    CHECK (class_level IN ('Class 9', 'Class 10', 'Class 11', 'Class 12'));

-- ==============================================================================
-- 5. STORAGE BUCKET POLICIES FOR STUDY-MATERIALS (#17)
-- ==============================================================================
DROP POLICY IF EXISTS "Staff can manage study-materials storage" ON storage.objects;
CREATE POLICY "Staff can manage study-materials storage"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'study-materials' AND public.is_teacher_or_admin())
    WITH CHECK (bucket_id = 'study-materials' AND public.is_teacher_or_admin());
