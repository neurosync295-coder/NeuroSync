-- ==============================================================================
-- NeuroSync Exemplar Active Users Seed Script (Idempotent & Schema-Adaptive)
-- Creates & seeds 2 realistic Class 10 student accounts across the whole app:
--   User 1: Aditya Saha | Class 10 | Age 16 | Username: Aditya_4
--           Email: aditya4.demo@neurosync.app | Pass: (configurable)
--   User 2: Aryan Rawat | Class 10 | Age 16 | Username: Aryan_11
--           Email: aryan11.demo@neurosync.app | Pass: (configurable)
--
-- SECURITY NOTE: This script is intended for DEMO/TEST environments only.
-- Set SUPABASE_SEED_DEMO=true in environment to enable demo seeding.
-- DO NOT run in production environments.
--
-- Safe to re-run: replaces only these 2 demo users' seeded records and adapts
-- automatically to whichever optional migration columns exist in your DB.
-- ==============================================================================

DO $$
DECLARE
    v_aditya_email    TEXT := 'aditya4.demo@neurosync.app';
    v_aryan_email     TEXT := 'aryan11.demo@neurosync.app';
    v_demo_pass       TEXT;
    v_enable_seeding  BOOLEAN := (current_setting('app.seed_demo', true) = 'true');

    v_aditya_id    UUID;
    v_aryan_id     UUID;
    v_pass_hash    TEXT;

    v_now          TIMESTAMPTZ := now();
    v_day_ts       TIMESTAMPTZ;
    v_sess_ts      TIMESTAMPTZ;
    v_mood_ts      TIMESTAMPTZ;
    v_visit_ts     TIMESTAMPTZ;
    v_new_sess_id  UUID;

    v_has_subject_col       BOOLEAN := false;
    v_has_goal_col          BOOLEAN := false;
    v_has_completed_at_col  BOOLEAN := false;
    v_has_xp_awarded_col    BOOLEAN := false;
    v_has_class_col         BOOLEAN := false;
    v_has_email_col         BOOLEAN := false;
    v_has_reward_counts_col BOOLEAN := false;
    v_has_last_earned_col   BOOLEAN := false;
    v_has_is_featured_col   BOOLEAN := false;
    v_has_mat_type_col      BOOLEAN := false;
    v_has_mat_app_stat_col  BOOLEAN := false;
    v_has_mat_app_at_col    BOOLEAN := false;
    v_has_fb_role_col       BOOLEAN := false;
    v_has_access_tbl        BOOLEAN := false;
    v_has_shield_tbl        BOOLEAN := false;
    v_has_feedback_tbl      BOOLEAN := false;

    v_patterns INT[] := ARRAY[
        1, 0, 1, 2, 1, 0, 1,
        1, 2, 1, 0, 2, 1, 2,
        1, 2, 2, 1, 3, 2, 1,
        2, 3, 2, 2, 3, 1, 3,
        2, 3
    ];
    v_durs INT[] := ARRAY[35, 42, 28, 30, 45, 25, 15, 12, 50, 38, 22, 55];
    v_hours INT[] := ARRAY[18, 19, 17, 18, 19, 10, 22, 23, 16, 18, 14, 20];
    v_moods TEXT[] := ARRAY['Focused', 'Determined', 'Calm', 'Happy', 'Confident', 'Curious', 'Anxious', 'Tired', 'Stressed', 'Focused', 'Neutral', 'Determined'];
    v_subjects TEXT[] := ARRAY['Mathematics', 'Physics', 'Chemistry', 'Computer Science', 'Biology'];
    v_goals TEXT[] := ARRAY[
        'Quadratic Equations Practice',
        'Light Reflection & Refraction Numericals',
        'Chemical Equations Balancing',
        'Python Loops & Flowcharts',
        'Life Processes Revision'
    ];

    v_cursor INT := 1;
    v_idx INT;
    v_sess_count INT;
    v_dur INT;
    v_hr INT;
    v_mood TEXT;
    v_subj TEXT;
    v_goal TEXT;

    v_aditya_xp INT := 0;
    v_aryan_xp  INT := 0;

    v_mat_id_1 UUID;
    v_mat_id_2 UUID;
    v_mat_id_3 UUID;
BEGIN
    PERFORM set_config('neurosync.internal_rpc', 'true', true);

    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'focus_sessions' AND column_name = 'subject') INTO v_has_subject_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'focus_sessions' AND column_name = 'goal') INTO v_has_goal_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'focus_sessions' AND column_name = 'completed_at') INTO v_has_completed_at_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'focus_sessions' AND column_name = 'xp_awarded') INTO v_has_xp_awarded_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'class') INTO v_has_class_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email') INTO v_has_email_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rewards' AND column_name = 'breathing_sessions_count') INTO v_has_reward_counts_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rewards' AND column_name = 'last_earned_at') INTO v_has_last_earned_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'badges' AND column_name = 'is_featured') INTO v_has_is_featured_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'study_materials' AND column_name = 'material_type') INTO v_has_mat_type_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'study_materials' AND column_name = 'approval_status') INTO v_has_mat_app_stat_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'study_materials' AND column_name = 'approved_at') INTO v_has_mat_app_at_col;
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'feedback' AND column_name = 'user_role') INTO v_has_fb_role_col;

    v_has_access_tbl := to_regclass('public.site_access_logs') IS NOT NULL;
    v_has_shield_tbl := to_regclass('public.user_focus_status') IS NOT NULL;
    v_has_feedback_tbl := to_regclass('public.feedback') IS NOT NULL;

    -- ===================================================================
    -- SECURITY: Check if demo seeding is explicitly enabled
    -- Only seed demo users when app.seed_demo = 'true' environment variable is set
    -- ===================================================================
    IF NOT v_enable_seeding THEN
        RAISE NOTICE 'Demo user seeding is disabled (app.seed_demo not set). Skipping demo user creation.';
        RETURN;
    END IF;

    -- --------------------------------------------------------------------------
    -- 1. Create or reuse auth.users + auth.identities
    -- --------------------------------------------------------------------------
    v_pass_hash := extensions.crypt(v_demo_pass, extensions.gen_salt('bf'));

    SELECT id INTO v_aditya_id FROM auth.users WHERE email = v_aditya_email LIMIT 1;
    IF v_aditya_id IS NULL THEN
        v_aditya_id := gen_random_uuid();
        INSERT INTO auth.users (
            instance_id, id, aud, role, email, encrypted_password,
            email_confirmed_at, recovery_sent_at, last_sign_in_at,
            raw_app_meta_data, raw_user_meta_data,
            created_at, updated_at,
            confirmation_token, email_change, email_change_token_new, recovery_token,
            email_change_token_current, reauthentication_token, phone_change, phone_change_token,
            is_sso_user, is_anonymous
        ) VALUES (
            '00000000-0000-0000-0000-000000000000', v_aditya_id, 'authenticated', 'authenticated',
            v_aditya_email, v_pass_hash,
            v_now, NULL, v_now,
            '{"provider":"email","providers":["email"]}'::jsonb,
            '{"first_name":"Aditya","last_name":"Saha","full_name":"Aditya Saha"}'::jsonb,
            v_now - interval '35 days', v_now,
            '', '', '', '', '', '', '', '',
            false, false
        );
    ELSE
        UPDATE auth.users
        SET encrypted_password = v_pass_hash,
            email_confirmed_at = COALESCE(email_confirmed_at, v_now),
            updated_at = v_now
        WHERE id = v_aditya_id;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = v_aditya_id AND provider = 'email') THEN
        INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
        VALUES (
            gen_random_uuid(), v_aditya_id, v_aditya_id::text,
            jsonb_build_object('sub', v_aditya_id::text, 'email', v_aditya_email, 'email_verified', true, 'phone_verified', false),
            'email', v_now, v_now, v_now
        );
    END IF;

    SELECT id INTO v_aryan_id FROM auth.users WHERE email = v_aryan_email LIMIT 1;
    IF v_aryan_id IS NULL THEN
        v_aryan_id := gen_random_uuid();
        INSERT INTO auth.users (
            instance_id, id, aud, role, email, encrypted_password,
            email_confirmed_at, recovery_sent_at, last_sign_in_at,
            raw_app_meta_data, raw_user_meta_data,
            created_at, updated_at,
            confirmation_token, email_change, email_change_token_new, recovery_token,
            email_change_token_current, reauthentication_token, phone_change, phone_change_token,
            is_sso_user, is_anonymous
        ) VALUES (
            '00000000-0000-0000-0000-000000000000', v_aryan_id, 'authenticated', 'authenticated',
            v_aryan_email, v_pass_hash,
            v_now, NULL, v_now,
            '{"provider":"email","providers":["email"]}'::jsonb,
            '{"first_name":"Aryan","last_name":"Rawat","full_name":"Aryan Rawat"}'::jsonb,
            v_now - interval '35 days', v_now,
            '', '', '', '', '', '', '', '',
            false, false
        );
    ELSE
        UPDATE auth.users
        SET encrypted_password = v_pass_hash,
            email_confirmed_at = COALESCE(email_confirmed_at, v_now),
            updated_at = v_now
        WHERE id = v_aryan_id;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = v_aryan_id AND provider = 'email') THEN
        INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
        VALUES (
            gen_random_uuid(), v_aryan_id, v_aryan_id::text,
            jsonb_build_object('sub', v_aryan_id::text, 'email', v_aryan_email, 'email_verified', true, 'phone_verified', false),
            'email', v_now, v_now, v_now
        );
    END IF;

    -- --------------------------------------------------------------------------
    -- 2. Upsert public.profiles
    -- --------------------------------------------------------------------------
    INSERT INTO public.profiles (id, first_name, last_name, age, class_grade, username, role, updated_at)
    VALUES
        (v_aditya_id, 'Aditya', 'Saha', 16, 'Class 10', 'Aditya_4', 'Student', v_now),
        (v_aryan_id, 'Aryan', 'Rawat', 16, 'Class 10', 'Aryan_11', 'Student', v_now)
    ON CONFLICT (id) DO UPDATE SET
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        age = EXCLUDED.age,
        class_grade = EXCLUDED.class_grade,
        username = EXCLUDED.username,
        role = 'Student',
        updated_at = v_now;

    UPDATE public.profiles
    SET uid = UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 6))
    WHERE id IN (v_aditya_id, v_aryan_id) AND uid IS NULL;

    IF v_has_class_col THEN
        EXECUTE 'UPDATE public.profiles SET class = $1 WHERE id IN ($2, $3)'
        USING 'Class 10', v_aditya_id, v_aryan_id;
    END IF;

    IF v_has_email_col THEN
        EXECUTE 'UPDATE public.profiles SET email = $1 WHERE id = $2' USING v_aditya_email, v_aditya_id;
        EXECUTE 'UPDATE public.profiles SET email = $1 WHERE id = $2' USING v_aryan_email, v_aryan_id;
    END IF;

    -- --------------------------------------------------------------------------
    -- 3. Clean previous demo rows for these 2 users only (idempotent reset)
    -- --------------------------------------------------------------------------
    IF v_has_shield_tbl THEN
        DELETE FROM public.user_focus_status WHERE user_id IN (v_aditya_id, v_aryan_id);
    END IF;
    IF v_has_access_tbl THEN
        DELETE FROM public.site_access_logs WHERE user_id IN (v_aditya_id, v_aryan_id);
    END IF;
    IF v_has_feedback_tbl THEN
        DELETE FROM public.feedback WHERE user_id IN (v_aditya_id, v_aryan_id);
    END IF;

    DELETE FROM public.notifications WHERE user_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.chat_messages WHERE sender_id IN (v_aditya_id, v_aryan_id) OR receiver_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.challenges WHERE creator_id IN (v_aditya_id, v_aryan_id) OR competitor_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.friendships WHERE sender_id IN (v_aditya_id, v_aryan_id) OR receiver_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.likes WHERE user_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.study_materials WHERE uploader_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.badges WHERE user_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.focus_sessions WHERE user_id IN (v_aditya_id, v_aryan_id);
    DELETE FROM public.moods WHERE user_id IN (v_aditya_id, v_aryan_id);

    -- --------------------------------------------------------------------------
    -- 4. Seed 30 days of focus_sessions, moods & site_access_logs for Aditya_4
    -- --------------------------------------------------------------------------
    FOR v_idx IN 1..30 LOOP
        v_day_ts := date_trunc('day', v_now) - make_interval(days => 30 - v_idx);
        v_sess_count := v_patterns[v_idx];

        IF v_has_access_tbl THEN
            FOR s_i IN 1..(CASE WHEN v_sess_count > 0 THEN v_sess_count + (v_idx % 2) ELSE (CASE WHEN v_idx % 4 = 0 THEN 1 ELSE 0 END) END) LOOP
                v_visit_ts := v_day_ts + make_interval(hours => 8 + s_i * 3, mins => (s_i * 13) % 50);
                INSERT INTO public.site_access_logs (user_id, accessed_at, page)
                VALUES (v_aditya_id, v_visit_ts, '/html/dashboard.html');
            END LOOP;
        END IF;

        IF v_sess_count > 0 THEN
            FOR s_i IN 1..v_sess_count LOOP
                v_dur := v_durs[((v_cursor - 1) % array_length(v_durs, 1)) + 1];
                v_hr := (v_hours[((v_cursor - 1) % array_length(v_hours, 1)) + 1] + (s_i - 1)) % 24;
                v_mood := v_moods[((v_cursor - 1) % array_length(v_moods, 1)) + 1];
                v_subj := v_subjects[((v_cursor + v_idx) % array_length(v_subjects, 1)) + 1];
                v_goal := v_goals[((v_cursor + v_idx) % array_length(v_goals, 1)) + 1];

                v_sess_ts := v_day_ts + make_interval(hours => v_hr, mins => 15);
                IF v_sess_ts > v_now - interval '1 hour' THEN
                    v_sess_ts := v_now - make_interval(hours => 2 + s_i);
                END IF;
                v_mood_ts := v_sess_ts - interval '10 minutes';

                INSERT INTO public.focus_sessions (
                    user_id, start_time, duration_minutes, target_duration_minutes, completed, session_type
                ) VALUES (
                    v_aditya_id, v_sess_ts, v_dur, v_dur, true, 'Focus'
                ) RETURNING id INTO v_new_sess_id;

                IF v_has_subject_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET subject = $1 WHERE id = $2' USING v_subj, v_new_sess_id;
                END IF;
                IF v_has_goal_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET goal = $1 WHERE id = $2' USING v_goal, v_new_sess_id;
                END IF;
                IF v_has_completed_at_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET completed_at = $1 WHERE id = $2' USING (v_sess_ts + make_interval(mins => v_dur)), v_new_sess_id;
                END IF;
                IF v_has_xp_awarded_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET xp_awarded = true WHERE id = $1' USING v_new_sess_id;
                END IF;

                INSERT INTO public.moods (user_id, mood, timestamp)
                VALUES (v_aditya_id, v_mood, v_mood_ts);

                v_aditya_xp := v_aditya_xp + LEAST(GREATEST(v_dur, 1), 120) + 2;
                v_cursor := v_cursor + 1;
            END LOOP;
        END IF;

        IF v_idx % 3 = 0 THEN
            v_sess_ts := v_day_ts + interval '23 hours 10 minutes';
            IF v_sess_ts < v_now THEN
                INSERT INTO public.focus_sessions (
                    user_id, start_time, duration_minutes, target_duration_minutes, completed, session_type
                ) VALUES (
                    v_aditya_id, v_sess_ts, 0, 25, false, 'Focus'
                ) RETURNING id INTO v_new_sess_id;

                IF v_has_subject_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET subject = $1 WHERE id = $2' USING 'Physics', v_new_sess_id;
                END IF;
                IF v_has_xp_awarded_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET xp_awarded = false WHERE id = $1' USING v_new_sess_id;
                END IF;
            END IF;
        END IF;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 5. Seed 30 days of focus_sessions, moods & site_access_logs for Aryan_11
    -- --------------------------------------------------------------------------
    v_cursor := 3;
    FOR v_idx IN 1..30 LOOP
        v_day_ts := date_trunc('day', v_now) - make_interval(days => 30 - v_idx);
        v_sess_count := CASE WHEN v_idx % 2 = 0 THEN LEAST(2, v_patterns[v_idx]) ELSE GREATEST(0, v_patterns[v_idx] - 1) END;

        IF v_has_access_tbl AND v_sess_count > 0 THEN
            FOR s_i IN 1..v_sess_count LOOP
                v_visit_ts := v_day_ts + make_interval(hours => 15 + s_i * 2, mins => 10);
                INSERT INTO public.site_access_logs (user_id, accessed_at, page)
                VALUES (v_aryan_id, v_visit_ts, '/html/dashboard.html');
            END LOOP;
        END IF;

        IF v_sess_count > 0 THEN
            FOR s_i IN 1..v_sess_count LOOP
                v_dur := v_durs[((v_cursor - 1) % array_length(v_durs, 1)) + 1];
                v_hr := (v_hours[((v_cursor - 1) % array_length(v_hours, 1)) + 1] + 1) % 24;
                v_mood := v_moods[((v_cursor) % array_length(v_moods, 1)) + 1];
                v_subj := v_subjects[((v_cursor + 1) % array_length(v_subjects, 1)) + 1];

                v_sess_ts := v_day_ts + make_interval(hours => v_hr, mins => 25);
                IF v_sess_ts > v_now - interval '1 hour' THEN
                    v_sess_ts := v_now - make_interval(hours => 3 + s_i);
                END IF;

                INSERT INTO public.focus_sessions (
                    user_id, start_time, duration_minutes, target_duration_minutes, completed, session_type
                ) VALUES (
                    v_aryan_id, v_sess_ts, v_dur, v_dur, true, 'Focus'
                ) RETURNING id INTO v_new_sess_id;

                IF v_has_subject_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET subject = $1 WHERE id = $2' USING v_subj, v_new_sess_id;
                END IF;
                IF v_has_completed_at_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET completed_at = $1 WHERE id = $2' USING (v_sess_ts + make_interval(mins => v_dur)), v_new_sess_id;
                END IF;
                IF v_has_xp_awarded_col THEN
                    EXECUTE 'UPDATE public.focus_sessions SET xp_awarded = true WHERE id = $1' USING v_new_sess_id;
                END IF;

                INSERT INTO public.moods (user_id, mood, timestamp)
                VALUES (v_aryan_id, v_mood, v_sess_ts - interval '8 minutes');

                v_aryan_xp := v_aryan_xp + LEAST(GREATEST(v_dur, 1), 120) + 2;
                v_cursor := v_cursor + 1;
            END LOOP;
        END IF;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 6. Replace public.rewards matching exact computed XP & levels
    -- --------------------------------------------------------------------------
    DELETE FROM public.rewards WHERE user_id IN (v_aditya_id, v_aryan_id);

    INSERT INTO public.rewards (user_id, total_points, avatar_level)
    VALUES
        (
            v_aditya_id, v_aditya_xp,
            CASE WHEN v_aditya_xp < 50 THEN 1 WHEN v_aditya_xp < 150 THEN 2 WHEN v_aditya_xp < 350 THEN 3 WHEN v_aditya_xp < 600 THEN 4 WHEN v_aditya_xp < 1000 THEN 5 WHEN v_aditya_xp < 1500 THEN 6 ELSE 7 END
        ),
        (
            v_aryan_id, v_aryan_xp,
            CASE WHEN v_aryan_xp < 50 THEN 1 WHEN v_aryan_xp < 150 THEN 2 WHEN v_aryan_xp < 350 THEN 3 WHEN v_aryan_xp < 600 THEN 4 WHEN v_aryan_xp < 1000 THEN 5 WHEN v_aryan_xp < 1500 THEN 6 ELSE 7 END
        );

    IF v_has_last_earned_col THEN
        EXECUTE 'UPDATE public.rewards SET last_earned_at = $1 WHERE user_id IN ($2, $3)' USING v_now, v_aditya_id, v_aryan_id;
    END IF;

    IF v_has_reward_counts_col THEN
        EXECUTE 'UPDATE public.rewards SET breathing_sessions_count = 12, vault_views_count = 18, vault_downloads_count = 6 WHERE user_id = $1' USING v_aditya_id;
        EXECUTE 'UPDATE public.rewards SET breathing_sessions_count = 7, vault_views_count = 11, vault_downloads_count = 4 WHERE user_id = $1' USING v_aryan_id;
    END IF;

    -- --------------------------------------------------------------------------
    -- 7. Seed public.badges
    -- --------------------------------------------------------------------------
    INSERT INTO public.badges (user_id, type, name, description) VALUES
        (v_aditya_id, 'first_mood', 'First Step', 'Logged your first mood'),
        (v_aditya_id, 'mood_5', 'Mood Log Starter', 'Log 5 emotional states'),
        (v_aditya_id, 'mood_25', 'Self-Aware Node', 'Log 25 emotional states'),
        (v_aditya_id, 'focus_1', 'First Timer', 'Completed your first focus session'),
        (v_aditya_id, 'focus_5', 'Focus Initiate', 'Completed 5 focus sessions'),
        (v_aditya_id, 'focus_10', 'Decathlon', 'Completed 10 focus sessions'),
        (v_aditya_id, 'focus_25', 'Focus Elite', 'Completed 25 focus sessions'),
        (v_aditya_id, 'marathon_15m', 'Micro Focus', 'Completed a 15-minute focus session'),
        (v_aditya_id, 'marathon_30m', 'Half Hour Hero', 'Completed a 30-minute focus session'),
        (v_aditya_id, 'marathon_45m', 'Standard Session', 'Completed a 45-minute focus session'),
        (v_aditya_id, 'marathon_5h', 'Endurance Runner', 'Total focus time exceeds 5 hours'),
        (v_aditya_id, 'marathon_10h', 'Unyielding Node', 'Total focus time exceeds 10 hours'),
        (v_aditya_id, 'streak_3', 'Triple Threat', 'Maintained a 3-day focus streak'),
        (v_aditya_id, 'streak_5', 'Work Week', 'Maintained a 5-day focus streak'),
        (v_aditya_id, 'streak_7', 'Consistency King', 'Maintained a 7-day focus streak'),
        (v_aditya_id, 'point_100', 'Points Spark', 'Reached 100 total points'),
        (v_aditya_id, 'point_500', 'Halfway to K', 'Reached 500 total points'),
        (v_aditya_id, 'point_1k', 'Knowledge Seeker', 'Reached 1000 total points'),
        (v_aditya_id, 'level_2', 'Level 2 Sync', 'Reach Avatar Level 2'),
        (v_aditya_id, 'level_3', 'Level 3 Sync', 'Reach Avatar Level 3'),
        (v_aditya_id, 'level_4', 'Level 4 Sync', 'Reach Avatar Level 4'),
        (v_aditya_id, 'level_5', 'Level 5 Sync', 'Reach Avatar Level 5'),
        (v_aditya_id, 'level_6', 'Level 6 Sync', 'Reach Avatar Level 6'),
        (v_aditya_id, 'level_7', 'Level 7 Sync', 'Reach Avatar Level 7'),
        (v_aditya_id, 'zen_10', 'Zen Master', '10 moods + 10 focus sessions logged'),
        (v_aditya_id, 'subj_math', 'Euler''s Heir', 'Complete 10 Maths focus sessions'),
        (v_aditya_id, 'breath_1', 'First Breath', 'Complete a breathing coping exercise'),
        (v_aditya_id, 'breath_10', 'Breath Master', 'Complete 10 breathing exercises'),

        (v_aryan_id, 'first_mood', 'First Step', 'Logged your first mood'),
        (v_aryan_id, 'mood_5', 'Mood Log Starter', 'Log 5 emotional states'),
        (v_aryan_id, 'focus_1', 'First Timer', 'Completed your first focus session'),
        (v_aryan_id, 'focus_5', 'Focus Initiate', 'Completed 5 focus sessions'),
        (v_aryan_id, 'focus_10', 'Decathlon', 'Completed 10 focus sessions'),
        (v_aryan_id, 'marathon_30m', 'Half Hour Hero', 'Completed a 30-minute focus session'),
        (v_aryan_id, 'marathon_45m', 'Standard Session', 'Completed a 45-minute focus session'),
        (v_aryan_id, 'streak_3', 'Triple Threat', 'Maintained a 3-day focus streak'),
        (v_aryan_id, 'streak_5', 'Work Week', 'Maintained a 5-day focus streak'),
        (v_aryan_id, 'point_100', 'Points Spark', 'Reached 100 total points'),
        (v_aryan_id, 'point_500', 'Halfway to K', 'Reached 500 total points'),
        (v_aryan_id, 'level_2', 'Level 2 Sync', 'Reach Avatar Level 2'),
        (v_aryan_id, 'level_3', 'Level 3 Sync', 'Reach Avatar Level 3'),
        (v_aryan_id, 'level_4', 'Level 4 Sync', 'Reach Avatar Level 4'),
        (v_aryan_id, 'subj_phys', 'Newton''s Peer', 'Complete 10 Physics focus sessions');

    IF v_has_is_featured_col THEN
        EXECUTE 'UPDATE public.badges SET is_featured = true WHERE user_id = $1 AND type IN (''focus_25'', ''streak_7'', ''subj_math'')' USING v_aditya_id;
        EXECUTE 'UPDATE public.badges SET is_featured = true WHERE user_id = $1 AND type IN (''focus_10'', ''streak_5'', ''subj_phys'')' USING v_aryan_id;
    END IF;

    -- --------------------------------------------------------------------------
    -- 8. Seed Class 10 Study Library Materials & Likes
    -- --------------------------------------------------------------------------
    INSERT INTO public.study_materials (
        title, chapter_name, class_level, subject, description,
        credit_author, file_path, status,
        uploader_id, uploader_email, uploader_name
    ) VALUES
        ('Trigonometry Identities Formula Sheet', 'Introduction to Trigonometry', 'Class 10', 'Mathematics', 'Concise identity proofs and standard angle table for Class 10.', 'Aditya Saha', '10th/Mathematics/Exemplar/aditya_trig_sheet.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('Quadratic Equations Discriminant Guide', 'Quadratic Equations', 'Class 10', 'Mathematics', 'Solved word problems and nature of roots summary.', 'Aditya Saha', '10th/Mathematics/Exemplar/aditya_quad_guide.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('Statistics Mean Median Mode Worksheet', 'Statistics', 'Class 10', 'Mathematics', 'Grouped data step-deviation and ogive notes.', 'Aditya Saha', '10th/Mathematics/Exemplar/aditya_stats_notes.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('Ray Optics Mirror & Lens Sign Rules', 'Light - Reflection and Refraction', 'Class 10', 'Physics', 'Cartesian sign convention and magnification numericals.', 'Aditya Saha', '10th/Physics/Exemplar/aditya_optics_notes.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('Electricity & Ohm Law Circuit Pack', 'Electricity', 'Class 10', 'Physics', 'Series-parallel resistance problems from past papers.', 'Aditya Saha', '10th/Physics/Exemplar/aditya_electricity_pyq.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('Carbon & Its Compounds Functional Groups', 'Carbon and its Compounds', 'Class 10', 'Chemistry', 'Homologous series and IUPAC naming flowchart.', 'Aditya Saha', '10th/Chemistry/Exemplar/aditya_carbon_notes.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('SQL & Python Basics Quick Reference', 'Database & Logic', 'Class 10', 'Computer Science', 'Loop patterns and query syntax cheat sheet.', 'Aditya Saha', '10th/Computer Science/Exemplar/aditya_cs_notes.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),
        ('Life Processes Diagram Summary', 'Life Processes', 'Class 10', 'Biology', 'Respiration, circulation, and nephron diagrams.', 'Aditya Saha', '10th/Biology/Exemplar/aditya_bio_notes.pdf', 'approved', v_aditya_id, v_aditya_email, 'Aditya Saha'),

        ('Coordinate Geometry Distance & Section', 'Coordinate Geometry', 'Class 10', 'Mathematics', 'Solved examples for mid-point and area formulas.', 'Aryan Rawat', '10th/Mathematics/Exemplar/aryan_coord_notes.pdf', 'approved', v_aryan_id, v_aryan_email, 'Aryan Rawat'),
        ('Magnetic Effects of Electric Current', 'Magnetic Effects', 'Class 10', 'Physics', 'Right-hand thumb rule and Fleming left-hand rule.', 'Aryan Rawat', '10th/Physics/Exemplar/aryan_magnetism_notes.pdf', 'approved', v_aryan_id, v_aryan_email, 'Aryan Rawat'),
        ('First Flight Chapter Summaries', 'Prose & Poetry', 'Class 10', 'English', 'Key themes and character sketches for board prep.', 'Aryan Rawat', '10th/English/Exemplar/aryan_english_notes.pdf', 'approved', v_aryan_id, v_aryan_email, 'Aryan Rawat'),
        ('Nationalism in India Timeline', 'History Chapter 2', 'Class 10', 'History', 'Chronological events from 1915 to 1934.', 'Aryan Rawat', '10th/History/Exemplar/aryan_history_notes.pdf', 'approved', v_aryan_id, v_aryan_email, 'Aryan Rawat');

    IF v_has_mat_type_col THEN
        EXECUTE 'UPDATE public.study_materials SET material_type = ''Notes'' WHERE uploader_id IN ($1, $2)' USING v_aditya_id, v_aryan_id;
    END IF;
    IF v_has_mat_app_stat_col THEN
        EXECUTE 'UPDATE public.study_materials SET approval_status = ''approved'' WHERE uploader_id IN ($1, $2)' USING v_aditya_id, v_aryan_id;
    END IF;
    IF v_has_mat_app_at_col THEN
        EXECUTE 'UPDATE public.study_materials SET approved_at = $1 WHERE uploader_id IN ($2, $3)' USING (v_now - interval '3 days'), v_aditya_id, v_aryan_id;
    END IF;

    SELECT id INTO v_mat_id_1 FROM public.study_materials WHERE file_path = '10th/Mathematics/Exemplar/aditya_trig_sheet.pdf' LIMIT 1;
    SELECT id INTO v_mat_id_2 FROM public.study_materials WHERE file_path = '10th/Physics/Exemplar/aryan_magnetism_notes.pdf' LIMIT 1;
    SELECT id INTO v_mat_id_3 FROM public.study_materials WHERE file_path = '10th/Chemistry/Exemplar/aditya_carbon_notes.pdf' LIMIT 1;

    IF v_mat_id_1 IS NOT NULL THEN
        INSERT INTO public.likes (post_id, user_id) VALUES (v_mat_id_1::text, v_aryan_id), (v_mat_id_1::text, v_aditya_id) ON CONFLICT DO NOTHING;
    END IF;
    IF v_mat_id_2 IS NOT NULL THEN
        INSERT INTO public.likes (post_id, user_id) VALUES (v_mat_id_2::text, v_aditya_id) ON CONFLICT DO NOTHING;
    END IF;
    IF v_mat_id_3 IS NOT NULL THEN
        INSERT INTO public.likes (post_id, user_id) VALUES (v_mat_id_3::text, v_aditya_id), (v_mat_id_3::text, v_aryan_id) ON CONFLICT DO NOTHING;
    END IF;

    -- --------------------------------------------------------------------------
    -- 9. Seed Accepted Friendship, 1v1 Challenges & Historical Chat Messages
    -- --------------------------------------------------------------------------
    INSERT INTO public.friendships (sender_id, receiver_id, status, created_at, updated_at)
    VALUES (v_aditya_id, v_aryan_id, 'accepted', v_now - interval '14 days', v_now - interval '14 days');

    INSERT INTO public.challenges (
        creator_id, competitor_id, challenge_type, duration, session_length_filter,
        status, start_date, end_date, creator_points, competitor_points, created_at, updated_at
    ) VALUES (
        v_aryan_id, v_aditya_id, 'highest_focus_time', '1week', 15,
        'active', v_now - interval '4 days', v_now + interval '3 days', 160, 140,
        v_now - interval '4 days', v_now - interval '2 hours'
    );

    INSERT INTO public.challenges (
        creator_id, competitor_id, challenge_type, duration, session_length_filter,
        status, start_date, end_date, creator_points, competitor_points, winner_id, created_at, updated_at
    ) VALUES (
        v_aditya_id, v_aryan_id, 'most_focus_sessions', '3days', 20,
        'completed', v_now - interval '11 days', v_now - interval '8 days', 90, 70, v_aditya_id,
        v_now - interval '11 days', v_now - interval '8 days'
    );

    INSERT INTO public.chat_messages (sender_id, receiver_id, content, type, is_read, created_at) VALUES
        (v_aditya_id, v_aryan_id, 'Hey Aryan! Ready for our Class 10 Physics & Maths sprint this week?', 'text', true, v_now - interval '2 days'),
        (v_aryan_id, v_aditya_id, 'Yes! Just uploaded Magnetism notes to the Study Vault too.', 'text', true, v_now - interval '2 days' + interval '5 minutes'),
        (v_aditya_id, v_aryan_id, 'Saw them, super clean! My Golden Hour chart says I finish 92% of sessions around 6 PM.', 'text', true, v_now - interval '1 day'),
        (v_aryan_id, v_aditya_id, 'Nice! I am ahead 160 to 140 in our 1-week challenge right now 😄', 'text', true, v_now - interval '4 hours'),
        (v_aditya_id, v_aryan_id, 'Wait till tonight — the Win Meter says two 25-min sessions flip the odds!', 'text', false, v_now - interval '1 hour');

    IF v_has_shield_tbl THEN
        INSERT INTO public.user_focus_status (user_id, goal, is_active, is_paused, planned_end_at, remaining_seconds, updated_at)
        VALUES (
            v_aryan_id,
            'Class 10 Trigonometry PYQs',
            true,
            false,
            v_now + interval '15 minutes',
            900,
            v_now
        );
    END IF;

    -- --------------------------------------------------------------------------
    -- 10. Seed Notifications & Platform Feedback
    -- --------------------------------------------------------------------------
    INSERT INTO public.notifications (user_id, message, type, is_read, created_at) VALUES
        (v_aditya_id, 'Your study material "Trigonometry Identities Formula Sheet" was approved!', 'approval', false, v_now - interval '12 days'),
        (v_aditya_id, 'Aryan Rawat accepted your 1-week Highest Focus Time challenge.', 'challenge', true, v_now - interval '4 days'),
        (v_aditya_id, 'Badge Unlocked: Consistency King (7-day focus streak)!', 'badge', false, v_now - interval '6 hours'),

        (v_aryan_id, 'Your study material "Magnetic Effects of Electric Current" was approved!', 'approval', true, v_now - interval '6 days'),
        (v_aryan_id, 'You are currently leading 160 - 140 vs Aditya Saha!', 'challenge', false, v_now - interval '3 hours');

    IF v_has_feedback_tbl THEN
        INSERT INTO public.feedback (user_id, user_email, user_name, feedback_type, subject, message, rating, created_at) VALUES
            (v_aditya_id, v_aditya_email, 'Aditya Saha', 'feature', 'Golden Hour & Win Meter', 'The 10 mathematical charts really help plan my Class 10 board revision schedule!', 5, v_now - interval '5 days'),
            (v_aryan_id, v_aryan_email, 'Aryan Rawat', 'general', 'Focus Shield & Social Sync', 'Challenge tracking and Focus Shield keep distractions away during Physics practice.', 5, v_now - interval '3 days');

        IF v_has_fb_role_col THEN
            EXECUTE 'UPDATE public.feedback SET user_role = ''Student'', user_class = ''Class 10'', status = ''resolved'' WHERE user_id IN ($1, $2)' USING v_aditya_id, v_aryan_id;
        END IF;
    END IF;

    RAISE NOTICE 'Seeded Aditya_4 (% | XP: %) and Aryan_11 (% | XP: %) successfully.', v_aditya_id, v_aditya_xp, v_aryan_id, v_aryan_xp;
END
$$;
