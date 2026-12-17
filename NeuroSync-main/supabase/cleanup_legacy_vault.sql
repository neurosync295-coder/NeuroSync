-- ==============================================================================
-- NeuroSync Legacy Vault Audit & Cleanup Script (Idempotent)
-- Target: public.study_materials vs storage.objects (bucket_id = 'study-materials')
--
-- Findings from live audit:
--   - 6 empty "Archive Initialization" rows (file_path IS NULL) in Class 10
--   - 8 legacy "10th/Maths/..." rows missing from Storage
--   - 12 synthetic "10th/*/Exemplar/(aditya|aryan)_*" rows from seed_exemplar_users.sql
--     that have no backing PDF in Storage
-- ==============================================================================

-- 1. AUDIT PREVIEW (Safe read-only check before deleting)
SELECT
  id,
  class_level,
  subject,
  title,
  file_path,
  COALESCE(resource_type, 'pdf') AS resource_type,
  status
FROM public.study_materials m
WHERE COALESCE(m.resource_type, 'pdf') = 'pdf'
  AND (
    NULLIF(btrim(m.file_path), '') IS NULL
    OR m.title = 'Archive Initialization'
    OR (
      m.file_path NOT LIKE 'interactive/%'
      AND NOT EXISTS (
        SELECT 1
        FROM storage.objects o
        WHERE o.bucket_id = 'study-materials'
          AND o.name = m.file_path
      )
    )
  )
ORDER BY m.class_level, m.file_path NULLS FIRST;


-- 2. CLEANUP: Empty placeholder rows ("Archive Initialization" / missing file_path)
DELETE FROM public.study_materials
WHERE COALESCE(resource_type, 'pdf') = 'pdf'
  AND (
    title = 'Archive Initialization'
    OR NULLIF(btrim(file_path), '') IS NULL
  );


-- 3. CLEANUP: Orphaned legacy PDF rows (like 10th/Maths/*) missing in Storage
--    Preserves interactive/* modules and optional Exemplar demo rows below.
DELETE FROM public.study_materials m
WHERE COALESCE(m.resource_type, 'pdf') = 'pdf'
  AND m.file_path IS NOT NULL
  AND m.file_path NOT LIKE 'interactive/%'
  AND m.file_path NOT LIKE '%/Exemplar/%'
  AND NOT EXISTS (
    SELECT 1
    FROM storage.objects o
    WHERE o.bucket_id = 'study-materials'
      AND o.name = m.file_path
  );


-- 4. OPTIONAL: Uncomment to also remove the 12 synthetic Exemplar PDF rows
--    (from supabase/seed_exemplar_users.sql) that have no Storage PDF file.
-- DELETE FROM public.study_materials m
-- WHERE COALESCE(m.resource_type, 'pdf') = 'pdf'
--   AND m.file_path LIKE '%/Exemplar/%'
--   AND NOT EXISTS (
--     SELECT 1
--     FROM storage.objects o
--     WHERE o.bucket_id = 'study-materials'
--       AND o.name = m.file_path
--   );
