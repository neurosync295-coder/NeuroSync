-- ==============================================================================
-- NeuroSync Study Vault Versatility Migration (Idempotent)
-- Features:
--   1. Extends public.study_materials for multi-format resources (PDF, Quiz,
--      Flashcards, Cheat Sheet, Video) with structured interactive_payload JSONB,
--      tags, difficulty, and estimated_minutes.
--   2. Adds public.user_material_progress for per-user Bookmarks, Revised status,
--      and best Quiz scores with strict owner-only RLS.
-- ==============================================================================

-- 1. Extend public.study_materials for multi-format resources
ALTER TABLE public.study_materials
  ADD COLUMN IF NOT EXISTS resource_type TEXT NOT NULL DEFAULT 'pdf',
  ADD COLUMN IF NOT EXISTS interactive_payload JSONB,
  ADD COLUMN IF NOT EXISTS external_url TEXT,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS difficulty TEXT,
  ADD COLUMN IF NOT EXISTS estimated_minutes INTEGER;

ALTER TABLE public.study_materials
  DROP CONSTRAINT IF EXISTS chk_study_materials_resource_type;
ALTER TABLE public.study_materials
  ADD CONSTRAINT chk_study_materials_resource_type
  CHECK (resource_type IN ('pdf', 'quiz', 'flashcards', 'sheet', 'video'));

ALTER TABLE public.study_materials
  DROP CONSTRAINT IF EXISTS chk_study_materials_difficulty;
ALTER TABLE public.study_materials
  ADD CONSTRAINT chk_study_materials_difficulty
  CHECK (difficulty IS NULL OR difficulty IN ('foundation', 'core', 'hots'));

ALTER TABLE public.study_materials
  DROP CONSTRAINT IF EXISTS chk_study_materials_estimated_minutes;
ALTER TABLE public.study_materials
  ADD CONSTRAINT chk_study_materials_estimated_minutes
  CHECK (estimated_minutes IS NULL OR (estimated_minutes >= 1 AND estimated_minutes <= 300));

CREATE INDEX IF NOT EXISTS idx_study_materials_class_status_type
  ON public.study_materials (class_level, status, resource_type);

CREATE INDEX IF NOT EXISTS idx_study_materials_tags_gin
  ON public.study_materials USING GIN (tags);


-- 2. Per-user Bookmarks, Revision Tracking & Quiz Scores
CREATE TABLE IF NOT EXISTS public.user_material_progress (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES public.study_materials(id) ON DELETE CASCADE,
  is_bookmarked BOOLEAN NOT NULL DEFAULT false,
  is_revised BOOLEAN NOT NULL DEFAULT false,
  last_quiz_score INTEGER CHECK (last_quiz_score IS NULL OR (last_quiz_score >= 0 AND last_quiz_score <= 100)),
  revised_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, material_id)
);

CREATE INDEX IF NOT EXISTS idx_user_material_progress_user
  ON public.user_material_progress (user_id, is_bookmarked, is_revised);

ALTER TABLE public.user_material_progress ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_material_progress FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_material_progress TO authenticated;

DROP POLICY IF EXISTS "Users can view own material progress" ON public.user_material_progress;
CREATE POLICY "Users can view own material progress"
  ON public.user_material_progress
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own material progress" ON public.user_material_progress;
CREATE POLICY "Users can insert own material progress"
  ON public.user_material_progress
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own material progress" ON public.user_material_progress;
CREATE POLICY "Users can update own material progress"
  ON public.user_material_progress
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own material progress" ON public.user_material_progress;
CREATE POLICY "Users can delete own material progress"
  ON public.user_material_progress
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
