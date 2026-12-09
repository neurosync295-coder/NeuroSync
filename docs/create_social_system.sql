-- NeuroSync Social, Chat, and Challenge System Database Schema Migration
-- Run this script in your Supabase SQL Editor.

-- 1. UID GENERATOR ENGINE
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
        -- Generate 6 random uppercase letters
        new_uid := '';
        FOR i IN 1..6 LOOP
            new_uid := new_uid || chr(65 + floor(random() * 26)::int);
        END LOOP;
        
        -- Verify uniqueness
        IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE uid = new_uid) THEN
            done := TRUE;
        END IF;
    END LOOP;
    RETURN new_uid;
END;
$$;

-- 2. UPDATE PROFILES TABLE
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS uid VARCHAR(6) UNIQUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;

-- Populate existing users with random UIDs
UPDATE public.profiles SET uid = public.generate_unique_uid() WHERE uid IS NULL;

-- Automatically generate UIDs for new users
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

DROP TRIGGER IF EXISTS tr_generate_profile_uid ON public.profiles;
CREATE TRIGGER tr_generate_profile_uid
BEFORE INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_profile_uid();


-- 3. FRIENDSHIPS TABLE
CREATE TABLE IF NOT EXISTS public.friendships (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    sender_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    receiver_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    status TEXT CHECK (status IN ('pending', 'accepted', 'rejected')) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    CONSTRAINT unique_friendship UNIQUE (sender_id, receiver_id)
);

-- Enable RLS
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

-- Policies for friendships
DROP POLICY IF EXISTS "Users can view own friendships" ON public.friendships;
CREATE POLICY "Users can view own friendships" ON public.friendships
    FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Users can send friendship requests" ON public.friendships;
CREATE POLICY "Users can send friendship requests" ON public.friendships
    FOR INSERT WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "Users can update own friendships" ON public.friendships;
CREATE POLICY "Users can update own friendships" ON public.friendships
    FOR UPDATE TO authenticated
    USING (auth.uid() = receiver_id AND status = 'pending')
    WITH CHECK (auth.uid() = receiver_id AND status IN ('accepted', 'rejected'));

DROP POLICY IF EXISTS "Users can delete own friendships" ON public.friendships;
CREATE POLICY "Users can delete own friendships" ON public.friendships
    FOR DELETE USING (auth.uid() = sender_id OR auth.uid() = receiver_id);


-- 4. CHAT MESSAGES TABLE
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    sender_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    receiver_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    content TEXT,
    type TEXT CHECK (type IN ('text', 'image', 'emoji', 'pdf')) NOT NULL DEFAULT 'text',
    file_url TEXT,
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Enable RLS
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- Policies for chat messages
DROP POLICY IF EXISTS "Users can view own chat messages" ON public.chat_messages;
CREATE POLICY "Users can view own chat messages" ON public.chat_messages
    FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Users can insert own chat messages" ON public.chat_messages;
CREATE POLICY "Users can insert own chat messages" ON public.chat_messages
    FOR INSERT WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "Users can update/delete own chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can update own chat status" ON public.chat_messages;
CREATE POLICY "Users can update own chat status" ON public.chat_messages
    FOR UPDATE TO authenticated
    USING (auth.uid() = receiver_id)
    WITH CHECK (auth.uid() = receiver_id);


-- 5. CHALLENGES TABLE
CREATE TABLE IF NOT EXISTS public.challenges (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    creator_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    competitor_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    challenge_type TEXT CHECK (challenge_type IN ('highest_focus_time', 'most_focus_sessions', 'longest_single_session')) NOT NULL,
    duration TEXT CHECK (duration IN ('3days', '1week', '2weeks', '1month')) NOT NULL,
    session_length_filter INTEGER NOT NULL DEFAULT 0, -- in minutes, 0 means any
    status TEXT CHECK (status IN ('pending', 'active', 'completed', 'rejected', 'canceled')) NOT NULL DEFAULT 'pending',
    start_date TIMESTAMP WITH TIME ZONE,
    end_date TIMESTAMP WITH TIME ZONE,
    creator_points INTEGER DEFAULT 0,
    competitor_points INTEGER DEFAULT 0,
    winner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Enable RLS
ALTER TABLE public.challenges ENABLE ROW LEVEL SECURITY;

-- Policies for challenges
DROP POLICY IF EXISTS "Users can view own challenges" ON public.challenges;
CREATE POLICY "Users can view own challenges" ON public.challenges
    FOR SELECT USING (auth.uid() = creator_id OR auth.uid() = competitor_id);

DROP POLICY IF EXISTS "Users can create challenges" ON public.challenges;
CREATE POLICY "Users can create challenges" ON public.challenges
    FOR INSERT TO authenticated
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

-- Direct client updates disabled (#4); transitions must use accept_challenge / reject_challenge / cancel_challenge RPCs
DROP POLICY IF EXISTS "Users can update own challenges" ON public.challenges;


-- 6. FOCUS SESSION SCORING TRIGGER
CREATE OR REPLACE FUNCTION public.on_focus_session_completed()
RETURNS TRIGGER AS $$
DECLARE
    challenge_rec RECORD;
    session_dur INTEGER;
BEGIN
    -- Only trigger when session is marked completed
    IF NEW.completed = true AND (TG_OP = 'INSERT' OR OLD.completed = false OR OLD.completed IS NULL) THEN
        session_dur := NEW.duration_minutes;
        -- If duration_minutes is 0 or null, fallback to target_duration_minutes
        IF session_dur IS NULL OR session_dur = 0 THEN
            session_dur := NEW.target_duration_minutes;
        END IF;

        -- Find all active challenges for this user
        FOR challenge_rec IN 
            SELECT * FROM public.challenges 
            WHERE status = 'active' 
              AND (creator_id = NEW.user_id OR competitor_id = NEW.user_id)
              AND NEW.start_time >= start_date 
              AND NEW.start_time <= end_date
        LOOP
            -- Check if session matches length filter
            IF session_dur >= challenge_rec.session_length_filter THEN
                -- Add points to the user
                IF NEW.user_id = challenge_rec.creator_id THEN
                    UPDATE public.challenges 
                    SET creator_points = creator_points + 10,
                        updated_at = now()
                    WHERE id = challenge_rec.id;
                ELSIF NEW.user_id = challenge_rec.competitor_id THEN
                    UPDATE public.challenges 
                    SET competitor_points = competitor_points + 10,
                        updated_at = now()
                    WHERE id = challenge_rec.id;
                END IF;
            END IF;
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_focus_session_completed ON public.focus_sessions;
CREATE TRIGGER tr_focus_session_completed
AFTER INSERT OR UPDATE ON public.focus_sessions
FOR EACH ROW
EXECUTE FUNCTION public.on_focus_session_completed();


-- 7. CHALLENGE RESOLUTION ENGINE
CREATE OR REPLACE FUNCTION check_and_resolve_challenges()
RETURNS JSON AS $$
DECLARE
    challenge_rec RECORD;
    winner_uuid UUID;
    winner_name TEXT;
    loser_name TEXT;
    desc_text TEXT;
    resolved_count INTEGER := 0;
BEGIN
    FOR challenge_rec IN 
        SELECT c.*, 
               p1.first_name || ' ' || p1.last_name as creator_name,
               p2.first_name || ' ' || p2.last_name as competitor_name
        FROM public.challenges c
        JOIN public.profiles p1 ON p1.id = c.creator_id
        JOIN public.profiles p2 ON p2.id = c.competitor_id
        WHERE c.status = 'active' AND c.end_date <= now()
    LOOP
        -- Determine winner
        IF challenge_rec.creator_points > challenge_rec.competitor_points THEN
            winner_uuid := challenge_rec.creator_id;
            winner_name := challenge_rec.creator_name;
            loser_name := challenge_rec.competitor_name;
        ELSIF challenge_rec.competitor_points > challenge_rec.creator_points THEN
            winner_uuid := challenge_rec.competitor_id;
            winner_name := challenge_rec.competitor_name;
            loser_name := challenge_rec.creator_name;
        ELSE
            winner_uuid := NULL; -- Draw
        END IF;

        -- Update challenge status
        UPDATE public.challenges 
        SET status = 'completed',
            winner_id = winner_uuid,
            updated_at = now()
        WHERE id = challenge_rec.id;

        -- Award 100 XP and Badge if there is a winner
        IF winner_uuid IS NOT NULL THEN
            -- Award 100 XP using the rewards table or direct addition
            INSERT INTO public.rewards (user_id, total_points, avatar_level)
            VALUES (winner_uuid, 100, 1)
            ON CONFLICT (user_id) DO UPDATE
            SET total_points = rewards.total_points + 100,
                last_earned_at = now();
                
            -- Recalculate level for winner
            UPDATE public.rewards r
            SET avatar_level = CASE 
                WHEN r.total_points < 50 THEN 1
                WHEN r.total_points < 150 THEN 2
                WHEN r.total_points < 350 THEN 3
                WHEN r.total_points < 600 THEN 4
                WHEN r.total_points < 1000 THEN 5
                WHEN r.total_points < 1500 THEN 6
                ELSE 7
            END
            WHERE r.user_id = winner_uuid;

            -- Create description for the award
            desc_text := 'Won focus challenge: ' || 
                         CASE 
                             WHEN challenge_rec.challenge_type = 'highest_focus_time' THEN 'Highest Focus Time'
                             WHEN challenge_rec.challenge_type = 'most_focus_sessions' THEN 'Most Focus Sessions'
                             ELSE 'Longest Focus Session'
                         END || 
                         ' (' || challenge_rec.duration || ') against ' || 
                         CASE WHEN winner_uuid = challenge_rec.creator_id THEN challenge_rec.competitor_name ELSE challenge_rec.creator_name END;

            -- Award Badge
            INSERT INTO public.badges (user_id, type, name, description)
            VALUES (
                winner_uuid, 
                'challenge_win_' || challenge_rec.id, 
                'Challenge Winner Trophy', 
                desc_text
            )
            ON CONFLICT (user_id, type) DO NOTHING;

            -- Notify Winner
            INSERT INTO public.notifications (user_id, message, type, data)
            VALUES (
                winner_uuid,
                'Congratulations! You won the challenge against ' || 
                CASE WHEN winner_uuid = challenge_rec.creator_id THEN challenge_rec.competitor_name ELSE challenge_rec.creator_name END || 
                ' and earned 100 XP + a Winner Trophy!',
                'challenge',
                json_build_object('challenge_id', challenge_rec.id, 'event', 'win')
            );

            -- Notify Loser
            INSERT INTO public.notifications (user_id, message, type, data)
            VALUES (
                CASE WHEN winner_uuid = challenge_rec.creator_id THEN challenge_rec.competitor_id ELSE challenge_rec.creator_id END,
                'The challenge with ' || winner_name || ' has ended. ' || winner_name || ' won the challenge.',
                'challenge',
                json_build_object('challenge_id', challenge_rec.id, 'event', 'loss')
            );
        ELSE
            -- Draw Notification for both
            INSERT INTO public.notifications (user_id, message, type, data)
            VALUES (
                challenge_rec.creator_id,
                'The challenge with ' || challenge_rec.competitor_name || ' ended in a draw.',
                'challenge',
                json_build_object('challenge_id', challenge_rec.id, 'event', 'draw')
            );
            
            INSERT INTO public.notifications (user_id, message, type, data)
            VALUES (
                challenge_rec.competitor_id,
                'The challenge with ' || challenge_rec.creator_name || ' ended in a draw.',
                'challenge',
                json_build_object('challenge_id', challenge_rec.id, 'event', 'draw')
            );
        END IF;

        resolved_count := resolved_count + 1;
    END LOOP;

    RETURN json_build_object('success', true, 'resolved_count', resolved_count);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- 8. STORAGE BUCKET CONFIGURATION FOR ATTACHMENTS
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'chat-attachments', 
    'chat-attachments', 
    false, -- Private bucket
    10485760, -- 10MB limit
    ARRAY['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- RLS Policies for storage.objects
DROP POLICY IF EXISTS "Allow chat members to read attachments" ON storage.objects;
CREATE POLICY "Allow chat members to read attachments" ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'chat-attachments' 
        AND (
            auth.uid()::text = split_part(name, '_', 1) 
            OR auth.uid()::text = split_part(split_part(name, '/', 1), '_', 2)
        )
    );

DROP POLICY IF EXISTS "Allow sender to upload attachments" ON storage.objects;
CREATE POLICY "Allow sender to upload attachments" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'chat-attachments' 
        AND auth.uid()::text = split_part(name, '_', 1)
    );
