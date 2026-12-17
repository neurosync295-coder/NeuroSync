-- 1. Drop existing table and associated items (WARNING: Wipes old study materials data)
DROP TABLE IF EXISTS public.study_materials CASCADE;

-- 2. Create the new study_materials table
CREATE TABLE public.study_materials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    title TEXT NOT NULL,
    chapter_name TEXT,
    class_level TEXT NOT NULL,         -- e.g., 'Class 10'
    subject TEXT NOT NULL,             -- e.g., 'Mathematics'
    material_type TEXT DEFAULT 'Notes', -- e.g., 'Notes', 'PYQ', 'Syllabus'
    description TEXT,
    credit_author TEXT,
    file_path TEXT UNIQUE,             -- Storage path: '10th/Maths/filename.pdf'
    file_url TEXT,                     -- Public URL of file
    file_size_bytes BIGINT,
    file_type TEXT,
    uploader_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    uploader_email TEXT,
    uploader_name TEXT,
    status TEXT DEFAULT 'pending' CHECK (status IN ('approved', 'pending', 'rejected')),
    approval_status TEXT DEFAULT 'pending' CHECK (approval_status IN ('approved', 'pending', 'rejected')),
    approved_at TIMESTAMPTZ
);

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.study_materials ENABLE ROW LEVEL SECURITY;

-- 4. Create RLS Policies
-- SELECT: Anyone (public and authenticated) can view approved materials
CREATE POLICY "Allow public select on approved" ON public.study_materials
    FOR SELECT USING (status = 'approved' OR approval_status = 'approved');

-- INSERT: Authenticated users can insert new pending materials under their own UID
CREATE POLICY "Allow authenticated insert" ON public.study_materials
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = uploader_id
        AND COALESCE(status, 'pending') = 'pending'
        AND COALESCE(approval_status, 'pending') = 'pending'
    );

-- UPDATE: Strictly restricted to teachers/admins
CREATE POLICY "Allow update for teachers or admins" ON public.study_materials
    FOR UPDATE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE id = auth.uid() AND (role = 'Teacher' OR role = 'Admin')
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE id = auth.uid() AND (role = 'Teacher' OR role = 'Admin')
        )
    );

-- DELETE: Strictly restricted to admins
CREATE POLICY "Allow delete for admins" ON public.study_materials
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE id = auth.uid() AND role = 'Admin'
        )
    );

-- 5. Grant permissions strictly to authenticated users (#31 — never anon)
GRANT ALL ON public.study_materials TO postgres;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.study_materials TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.study_materials FROM anon;

-- 6. Trigger to keep 'status' and 'approval_status' in sync automatically
CREATE OR REPLACE FUNCTION sync_study_materials_status()
RETURNS TRIGGER AS $$
BEGIN
    -- If 'status' is changed, sync 'approval_status'
    IF (TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status) OR (TG_OP = 'INSERT') THEN
        NEW.approval_status := NEW.status;
    -- If 'approval_status' is changed, sync 'status'
    ELSIF TG_OP = 'UPDATE' AND NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
        NEW.status := NEW.approval_status;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_status_trigger
BEFORE INSERT OR UPDATE ON public.study_materials
FOR EACH ROW
EXECUTE FUNCTION sync_study_materials_status();

-- 7. Seed default placeholder files so subjects appear in the library list
DO $$
DECLARE
    sys_user_id UUID;
    sys_email TEXT;
BEGIN
    SELECT id, email INTO sys_user_id, sys_email FROM auth.users LIMIT 1;

    IF sys_user_id IS NOT NULL THEN
        -- Seed standard subjects for Class 9 and 10
        INSERT INTO public.study_materials (title, class_level, subject, status, uploader_id, uploader_email, uploader_name)
        VALUES 
        ('Archive Initialization', 'Class 9', 'Mathematics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 9', 'Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 9', 'Social Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 9', 'English', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 9', 'Hindi', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 9', 'Computer Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        
        ('Archive Initialization', 'Class 10', 'Mathematics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 10', 'Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 10', 'Social Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 10', 'English', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 10', 'Hindi', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 10', 'Computer Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        
        -- Seed Class 11 unique subjects (PCM, PCB, Commerce, Arts streams)
        ('Archive Initialization', 'Class 11', 'English', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Physics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Maths', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Chemistry', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Computer Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Hindi', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Physical Education', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Botany', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Zoology', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Accountancy', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Business Studies', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Economics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Applied Mathematics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Entrepreneurship', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Informatics Practices', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Legal Studies', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'History', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Political Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Geography', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Sociology', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Psychology', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Home Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Fine Arts', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 11', 'Mass Media Studies', 'approved', sys_user_id, sys_email, 'System Seed'),

        -- Seed Class 12 unique subjects (PCM, PCB, Commerce, Arts streams)
        ('Archive Initialization', 'Class 12', 'English', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Physics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Maths', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Chemistry', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Computer Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Hindi', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Physical Education', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Botany', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Zoology', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Accountancy', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Business Studies', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Economics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Applied Mathematics', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Entrepreneurship', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Informatics Practices', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Legal Studies', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'History', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Political Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Geography', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Sociology', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Psychology', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Home Science', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Fine Arts', 'approved', sys_user_id, sys_email, 'System Seed'),
        ('Archive Initialization', 'Class 12', 'Mass Media Studies', 'approved', sys_user_id, sys_email, 'System Seed');

        -- Seed Class 10 Maths PDFs (pointing to your 'study-materials' bucket)
        INSERT INTO public.study_materials (
            title, class_level, subject, material_type, description, 
            file_path, file_url, uploader_id, uploader_email, status
        )
        VALUES 
        (
            'Coordinate Geometry - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Coordinate Geometry Chapter Notes', 
            '10th/Maths/Coordinate Geometry _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Coordinate Geometry _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Linear Equation in Two Variables - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Linear Equation in Two Variables Chapter Notes', 
            '10th/Maths/Linear Equation in Two Variables _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Linear Equation in Two Variables _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Polynomials - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Polynomials Chapter Notes', 
            '10th/Maths/Polynomials Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Polynomials Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Probability - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Probability Chapter Notes', 
            '10th/Maths/Probability _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Probability _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Quadratic Equation - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Quadratic Equation Chapter Notes', 
            '10th/Maths/Quadratic Equation _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Quadratic Equation _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Real Numbers - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Real Numbers Chapter Notes', 
            '10th/Maths/Real Numbers _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Real Numbers _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Statistics - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Statistics Chapter Notes', 
            '10th/Maths/Statistics _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Statistics _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        ),
        (
            'Surface Area and Volume - Short Notes', 
            'Class 10', 'Mathematics', 'Notes', 'Surface Area and Volume Chapter Notes', 
            '10th/Maths/Surface Area and Volume _ Short Notes.pdf', 
            'https://wpluzesjitwmklpwvqlv.supabase.co/storage/v1/object/public/study-materials/10th/Maths/Surface Area and Volume _ Short Notes.pdf', 
            sys_user_id, sys_email, 'approved'
        );
    END IF;
END $$;
