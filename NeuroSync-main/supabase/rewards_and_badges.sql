-- ==============================================================================
-- NeuroSync Rewards, Badges, Focus Sessions & Breathing Count Migrations
-- Covers Audit Items: #9, #15, #17, #30, #55, #83, #86, #99
-- ==============================================================================

-- 1. Add breathing_sessions_count and vault counters to rewards (#55, #27)
ALTER TABLE public.rewards
    ADD COLUMN IF NOT EXISTS breathing_sessions_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS vault_views_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS vault_downloads_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS vault_first_day_date DATE,
    ADD COLUMN IF NOT EXISTS vault_first_day_views INTEGER DEFAULT 0;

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

-- 4. Standardized add_points RPC (rejects arbitrary numeric XP; requires verified activity) (#15, #99)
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
        IF NOT EXISTS (
            SELECT 1 FROM public.moods
            WHERE user_id = user_uuid AND timestamp >= now() - INTERVAL '2 minutes'
        ) THEN
            RETURN json_build_object('success', false, 'message', 'No recent mood log found');
        END IF;
        v_rl := public.check_rate_limit('xp_mood_' || user_uuid::text, 3, 300);
        IF COALESCE((v_rl->>'allowed')::boolean, false) = false THEN
            RETURN json_build_object('success', false, 'message', COALESCE(v_rl->>'message', 'XP cooldown active'));
        END IF;
        points_to_add := 2;
    ELSIF activity_type = 'feedback' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.feedback
            WHERE user_id = user_uuid AND created_at >= now() - INTERVAL '2 minutes'
        ) THEN
            RETURN json_build_object('success', false, 'message', 'No recent feedback submission found');
        END IF;
        v_rl := public.check_rate_limit('xp_feedback_' || user_uuid::text, 3, 3600);
        IF COALESCE((v_rl->>'allowed')::boolean, false) = false THEN
            RETURN json_build_object('success', false, 'message', COALESCE(v_rl->>'message', 'XP cooldown active'));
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
            RETURN json_build_object('success', false, 'message', 'No unrewarded completed focus session found');
        END IF;
        PERFORM set_config('neurosync.internal_rpc', 'true', true);
        UPDATE public.focus_sessions SET xp_awarded = true WHERE id = v_focus_rec.id;
        points_to_add := LEAST(GREATEST(COALESCE(v_focus_rec.duration_minutes, 1), 1), 120);
    ELSE
        RETURN json_build_object('success', false, 'message', 'Invalid activity type');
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

-- 7. Server-side Study Library view/download counters (#27)
CREATE OR REPLACE FUNCTION public.increment_vault_counter(p_counter_type TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_views INTEGER := 0;
    v_downloads INTEGER := 0;
    v_first_day DATE;
    v_first_day_views INTEGER := 0;
    v_today DATE := (now() AT TIME ZONE 'UTC')::DATE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN json_build_object('success', false, 'message', 'Not authenticated');
    END IF;

    INSERT INTO public.rewards (user_id, total_points, avatar_level)
    VALUES (v_uid, 0, 1)
    ON CONFLICT (user_id) DO NOTHING;

    IF p_counter_type = 'view' THEN
        UPDATE public.rewards
        SET vault_views_count = COALESCE(vault_views_count, 0) + 1,
            vault_first_day_date = COALESCE(vault_first_day_date, v_today),
            vault_first_day_views = CASE
                WHEN COALESCE(vault_first_day_date, v_today) = v_today
                THEN COALESCE(vault_first_day_views, 0) + 1
                ELSE COALESCE(vault_first_day_views, 0)
            END
        WHERE user_id = v_uid
        RETURNING vault_views_count, vault_first_day_date, vault_first_day_views
        INTO v_views, v_first_day, v_first_day_views;
    ELSIF p_counter_type = 'download' THEN
        UPDATE public.rewards
        SET vault_downloads_count = COALESCE(vault_downloads_count, 0) + 1
        WHERE user_id = v_uid
        RETURNING vault_downloads_count INTO v_downloads;
    ELSE
        RETURN json_build_object('success', false, 'message', 'Invalid counter type');
    END IF;

    RETURN json_build_object(
        'success', true,
        'views', v_views,
        'downloads', v_downloads,
        'first_day_date', v_first_day,
        'first_day_views', v_first_day_views
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_vault_counter(TEXT) TO authenticated;

-- 8. Staff-only RPC to award XP to uploaders upon material approval (R4)
CREATE OR REPLACE FUNCTION public.admin_award_points(target_user_id UUID, xp_amount INTEGER)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    new_points INTEGER;
    new_level INTEGER;
    capped_xp INTEGER;
BEGIN
    IF NOT public.is_teacher_or_admin() THEN
        RAISE EXCEPTION 'Unauthorized: only teachers or administrators can award approval XP.';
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
        'target_user_id', target_user_id,
        'points_added', capped_xp,
        'total_points', new_points,
        'level', new_level
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_award_points(UUID, INTEGER) TO authenticated;

-- 9. Reconcile any historical rewards.avatar_level rows that predated current XP thresholds
UPDATE public.rewards
SET avatar_level = CASE
    WHEN COALESCE(total_points, 0) < 50 THEN 1
    WHEN total_points < 150 THEN 2
    WHEN total_points < 350 THEN 3
    WHEN total_points < 600 THEN 4
    WHEN total_points < 1000 THEN 5
    WHEN total_points < 1500 THEN 6
    ELSE 7
END
WHERE avatar_level IS DISTINCT FROM CASE
    WHEN COALESCE(total_points, 0) < 50 THEN 1
    WHEN total_points < 150 THEN 2
    WHEN total_points < 350 THEN 3
    WHEN total_points < 600 THEN 4
    WHEN total_points < 1000 THEN 5
    WHEN total_points < 1500 THEN 6
    ELSE 7
END;
