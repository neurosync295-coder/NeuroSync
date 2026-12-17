-- ==============================================================================
-- NeuroSync Google OAuth New-User Signup Fix (Idempotent)
-- Run in Supabase SQL Editor.
-- Fixes:
--   1. Allows Google OAuth avatar URLs (*.googleusercontent.com) in profiles.photo_url
--   2. Sets explicit search_path on profile triggers invoked during auth.users signup
--   3. Ensures protect_profile_role() safely handles supabase_auth_admin inserts
--   4. Ensures authenticated users can insert/update their own profile row
-- ==============================================================================

-- 1. Allow Google OAuth avatar URLs alongside Supabase profile-photos URLs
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

-- 2. Harden UID generator & trigger against GoTrue (supabase_auth_admin) search_path
CREATE OR REPLACE FUNCTION public.generate_unique_uid()
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  new_uid TEXT;
  done BOOLEAN := FALSE;
BEGIN
  WHILE NOT done LOOP
    new_uid := '';
    FOR i IN 1..6 LOOP
      new_uid := new_uid || chr(65 + floor(random() * 26)::int);
    END LOOP;

    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE uid = new_uid) THEN
      done := TRUE;
    END IF;
  END LOOP;
  RETURN new_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_profile_uid()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.uid IS NULL THEN
    NEW.uid := public.generate_unique_uid();
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Harden protect_profile_role() with search_path and safe INSERT defaults
CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('role', true) IN ('postgres', 'service_role', 'supabase_auth_admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := COALESCE(NULLIF(NEW.role, ''), 'Student');
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'Student';
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only administrators can modify account roles.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Ensure owner INSERT / UPDATE RLS policies exist on public.profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);
