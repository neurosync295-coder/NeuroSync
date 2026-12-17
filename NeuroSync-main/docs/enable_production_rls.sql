-- NeuroSync Production Row-Level Security (RLS) Configuration
-- ============================================================
-- Run this script in your Supabase SQL Editor to enforce strict server-side access control policies.

-- ──────────────────────────────────────────────────────────
-- 1. ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- ──────────────────────────────────────────────────────────
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_materials ENABLE ROW LEVEL SECURITY;

-- If these tables exist in your database, enable RLS
DO $$
BEGIN
    ALTER TABLE IF EXISTS public.moods ENABLE ROW LEVEL SECURITY;
    ALTER TABLE IF EXISTS public.comments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE IF EXISTS public.likes ENABLE ROW LEVEL SECURITY;
    ALTER TABLE IF EXISTS public.feedback ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;


-- ──────────────────────────────────────────────────────────
-- 2. CREATE POLICIES FOR PROFILES
-- ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Allow public select on profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles: owner or admin read full" ON public.profiles;

CREATE POLICY "Profiles: owner or admin read full" ON public.profiles
    FOR SELECT TO authenticated
    USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Users can insert own profile" ON public.profiles
    FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile" ON public.profiles
    FOR UPDATE TO authenticated USING (auth.uid() = id);


-- ──────────────────────────────────────────────────────────
-- 3. CREATE POLICIES FOR MOODS
-- ──────────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'moods' AND schemaname = 'public') THEN
        EXECUTE 'DROP POLICY IF EXISTS "Users can select own moods" ON public.moods;';
        EXECUTE 'DROP POLICY IF EXISTS "Users can insert own moods" ON public.moods;';
        EXECUTE 'DROP POLICY IF EXISTS "Users can delete own moods" ON public.moods;';
        
        EXECUTE 'CREATE POLICY "Users can select own moods" ON public.moods FOR SELECT USING (auth.uid() = user_id);';
        EXECUTE 'CREATE POLICY "Users can insert own moods" ON public.moods FOR INSERT WITH CHECK (auth.uid() = user_id);';
        EXECUTE 'CREATE POLICY "Users can delete own moods" ON public.moods FOR DELETE USING (auth.uid() = user_id);';
    END IF;
END $$;


-- ──────────────────────────────────────────────────────────
-- 4. CREATE POLICIES FOR COMMENTS
-- ──────────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'comments' AND schemaname = 'public') THEN
        EXECUTE 'DROP POLICY IF EXISTS "Allow public read on comments" ON public.comments;';
        EXECUTE 'DROP POLICY IF EXISTS "Allow authenticated insert on comments" ON public.comments;';
        EXECUTE 'DROP POLICY IF EXISTS "Allow owners to delete comments" ON public.comments;';
        
        EXECUTE 'CREATE POLICY "Allow public read on comments" ON public.comments FOR SELECT USING (true);';
        EXECUTE 'CREATE POLICY "Allow authenticated insert on comments" ON public.comments FOR INSERT WITH CHECK (auth.role() = ''authenticated'' AND auth.uid() = user_id);';
        EXECUTE 'CREATE POLICY "Allow owners to delete comments" ON public.comments FOR DELETE USING (auth.uid() = user_id);';
    END IF;
END $$;


-- ──────────────────────────────────────────────────────────
-- 5. CREATE POLICIES FOR LIKES
-- ──────────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'likes' AND schemaname = 'public') THEN
        EXECUTE 'DROP POLICY IF EXISTS "Allow public read on likes" ON public.likes;';
        EXECUTE 'DROP POLICY IF EXISTS "Allow authenticated toggle likes" ON public.likes;';
        
        EXECUTE 'CREATE POLICY "Allow public read on likes" ON public.likes FOR SELECT USING (true);';
        EXECUTE 'CREATE POLICY "Allow authenticated toggle likes" ON public.likes FOR ALL USING (auth.role() = ''authenticated'' AND auth.uid() = user_id);';
    END IF;
END $$;


-- ──────────────────────────────────────────────────────────
-- 6. CREATE POLICIES FOR FEEDBACK
-- ──────────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'feedback' AND schemaname = 'public') THEN
        EXECUTE 'DROP POLICY IF EXISTS "Users can view own feedback" ON public.feedback;';
        EXECUTE 'DROP POLICY IF EXISTS "Users can submit feedback" ON public.feedback;';
        EXECUTE 'DROP POLICY IF EXISTS "Admins can manage all feedback" ON public.feedback;';
        
        EXECUTE 'CREATE POLICY "Users can view own feedback" ON public.feedback FOR SELECT USING (auth.uid() = user_id);';
        EXECUTE 'CREATE POLICY "Users can submit feedback" ON public.feedback FOR INSERT WITH CHECK (auth.uid() = user_id);';
        EXECUTE 'CREATE POLICY "Admins can manage all feedback" ON public.feedback FOR ALL USING (
            EXISTS (
                SELECT 1 FROM public.profiles 
                WHERE id = auth.uid() AND role = ''Admin''
            )
        );';
    END IF;
END $$;


-- ──────────────────────────────────────────────────────────
-- 7. RE-ENFORCE POLICIES FOR FRIENDSHIPS & SOCIAL ITEMS
-- ──────────────────────────────────────────────────────────
-- Ensure friendships policies exist
DROP POLICY IF EXISTS "Users can view own friendships" ON public.friendships;
DROP POLICY IF EXISTS "Users can send friendship requests" ON public.friendships;
DROP POLICY IF EXISTS "Users can update own friendships" ON public.friendships;
DROP POLICY IF EXISTS "Users can delete own friendships" ON public.friendships;

CREATE POLICY "Users can view own friendships" ON public.friendships
    FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

CREATE POLICY "Users can send friendship requests" ON public.friendships
    FOR INSERT WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Users can update own friendships" ON public.friendships
    FOR UPDATE TO authenticated
    USING (auth.uid() = receiver_id AND status = 'pending')
    WITH CHECK (auth.uid() = receiver_id AND status IN ('accepted', 'rejected'));

CREATE POLICY "Users can delete own friendships" ON public.friendships
    FOR DELETE USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

-- Ensure chat messages policies exist
DROP POLICY IF EXISTS "Users can view own chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can transmit chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can update own chat status" ON public.chat_messages;

CREATE POLICY "Users can view own chat messages" ON public.chat_messages
    FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

CREATE POLICY "Users can transmit chat messages" ON public.chat_messages
    FOR INSERT WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Users can update own chat status" ON public.chat_messages
    FOR UPDATE TO authenticated
    USING (auth.uid() = receiver_id)
    WITH CHECK (auth.uid() = receiver_id);
