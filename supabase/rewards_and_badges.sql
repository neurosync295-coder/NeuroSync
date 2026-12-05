-- ==============================================================================
-- NeuroSync Rewards, Badges, Focus Sessions & Breathing Count Migrations
-- Covers Audit Items: #9, #15, #17, #30, #55, #83, #86, #99
-- ==============================================================================

-- 1. Add breathing_sessions_count to rewards (#55)
ALTER TABLE public.rewards
    ADD COLUMN IF NOT EXISTS breathing_sessions_count INTEGER DEFAULT 0;

-- 2. Add subject column to focus_sessions for subject specialization badges (#30)
ALTER TABLE public.focus_sessions
    ADD COLUMN IF NOT EXISTS subject TEXT;

-- 3. Server-side RPC to increment breathing count atomically (#55)
CREATE OR REPLACE FUNCTION public.increment_breathing_count()
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_count INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RETURN json_build_object('success', false, 'message', 'Not authenticated');
    END IF;

    INSERT INTO public.rewards (user_id, total_points, avatar_level, breathing_sessions_count)
    VALUES (v_uid, 0, 1, 1)
    ON CONFLICT (user_id) DO UPDATE
    SET breathing_sessions_count = COALESCE(rewards.breathing_sessions_count, 0) + 1
    RETURNING breathing_sessions_count INTO v_count;

    RETURN json_build_object('success', true, 'count', v_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_breathing_count() TO authenticated;

-- 4. Standardized add_points RPC supporting numeric XP and legacy activity names (#15, #99)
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
BEGIN
    IF user_uuid IS NULL THEN
        RETURN json_build_object('success', false, 'message', 'Not authenticated');
    END IF;

    IF activity_type = 'mood' THEN points_to_add := 5;
    ELSIF activity_type = 'focus' THEN points_to_add := 20;
    ELSIF activity_type = 'focus_15' THEN points_to_add := 15;
    ELSIF activity_type = 'focus_25' THEN points_to_add := 25;
    ELSIF activity_type = 'focus_30' THEN points_to_add := 30;
    ELSIF activity_type = 'focus_45' THEN points_to_add := 45;
    ELSIF activity_type = 'focus_60' THEN points_to_add := 60;
    ELSIF activity_type = 'approval' THEN points_to_add := 10;
    ELSIF activity_type ~ '^[0-9]+$' THEN points_to_add := LEAST(activity_type::INTEGER, 200);
    ELSE points_to_add := 0;
    END IF;

    IF points_to_add <= 0 THEN
        RETURN json_build_object('success', false, 'message', 'Invalid activity type or zero points');
    END IF;

    INSERT INTO public.rewards (user_id, total_points, avatar_level)
    VALUES (user_uuid, points_to_add, 1)
    ON CONFLICT (user_id) DO UPDATE
    SET
        total_points = rewards.total_points + points_to_add,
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

-- 5. Badges RLS: block direct client inserts, allow reads & own is_featured updates (#83)
ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Badges: users read own" ON public.badges;
DROP POLICY IF EXISTS "Badges: server-only insert" ON public.badges;
DROP POLICY IF EXISTS "Badges: users update own featured" ON public.badges;

CREATE POLICY "Badges: users read own"
    ON public.badges
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Badges: server-only insert"
    ON public.badges
    FOR INSERT
    TO authenticated
    WITH CHECK (false);

CREATE POLICY "Badges: users update own featured"
    ON public.badges
    FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 6. Normalize existing class_grade / class_level values to canonical 'Class N' (#86, #87)
UPDATE public.profiles
SET class_grade = 'Class ' || regexp_replace(class_grade, '[^0-9]', '', 'g')
WHERE class_grade IS NOT NULL
  AND class_grade !~ '^Class [0-9]+$'
  AND regexp_replace(class_grade, '[^0-9]', '', 'g') <> '';

UPDATE public.study_materials
SET class_level = 'Class ' || regexp_replace(class_level, '[^0-9]', '', 'g')
WHERE class_level IS NOT NULL
  AND class_level !~ '^Class [0-9]+$'
  AND regexp_replace(class_level, '[^0-9]', '', 'g') <> '';
