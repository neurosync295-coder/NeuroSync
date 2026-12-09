-- ==============================================================================
-- NeuroSync Sitewide Production Security Hardening (Audit Part 2)
-- Covers Audit Items: #1, #2, #3, #4, #5, #6, #17, #28
-- Run in Supabase SQL Editor after admin_rls.sql & rewards_and_badges.sql
-- ==============================================================================

-- #1 · Prevent Self-Promotion Privilege Escalation on public.profiles
CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Allow privileged migrations / Edge Functions / GoTrue auth admin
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

DROP TRIGGER IF EXISTS tr_protect_profile_role ON public.profiles;
CREATE TRIGGER tr_protect_profile_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_role();


-- #2 · Restrict public.profiles SELECT (Owner or Admin) + Expose Safe public_profiles View
DROP POLICY IF EXISTS "Allow public select on profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles: owner or admin read full" ON public.profiles;

CREATE POLICY "Profiles: owner or admin read full"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.is_admin());

-- Non-sensitive profile projection for search, leaderboards, friends, and challenge banners
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT
  id,
  username,
  uid,
  first_name,
  last_name,
  photo_url,
  role,
  class_grade
FROM public.profiles;

REVOKE ALL ON public.public_profiles FROM anon;
GRANT SELECT ON public.public_profiles TO authenticated;


-- #3 · Restrict friendships UPDATE strictly to receiver_id on pending requests
DROP POLICY IF EXISTS "Users can update own friendships" ON public.friendships;
DROP POLICY IF EXISTS "Receiver can accept or reject pending requests" ON public.friendships;

CREATE POLICY "Receiver can accept or reject pending requests"
  ON public.friendships
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = receiver_id AND status = 'pending')
  WITH CHECK (auth.uid() = receiver_id AND status IN ('accepted', 'rejected'));

DROP POLICY IF EXISTS "Users can delete own friendships" ON public.friendships;
CREATE POLICY "Users can delete own friendships"
  ON public.friendships
  FOR DELETE
  TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);


-- #4 · Lock Down challenges Direct Client UPDATE + Add SECURITY DEFINER Transition RPCs
DROP POLICY IF EXISTS "Users can update own challenges" ON public.challenges;

CREATE OR REPLACE FUNCTION public.accept_challenge(p_challenge_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec RECORD;
  v_days INTEGER := 7;
  v_start TIMESTAMPTZ := now();
  v_end TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_rec
  FROM public.challenges
  WHERE id = p_challenge_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  IF v_rec.competitor_id <> v_uid THEN
    RAISE EXCEPTION 'Only the invited competitor can accept this challenge.';
  END IF;

  IF v_rec.status <> 'pending' THEN
    RAISE EXCEPTION 'Challenge is no longer pending.';
  END IF;

  v_days := CASE v_rec.duration
    WHEN '3days' THEN 3
    WHEN '1week' THEN 7
    WHEN '2weeks' THEN 14
    WHEN '1month' THEN 30
    ELSE 7
  END;
  v_end := v_start + make_interval(days => v_days);

  UPDATE public.challenges
  SET status = 'active',
      start_date = v_start,
      end_date = v_end,
      updated_at = now()
  WHERE id = p_challenge_id;

  RETURN json_build_object('success', true, 'start_date', v_start, 'end_date', v_end);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_challenge(p_challenge_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_rec
  FROM public.challenges
  WHERE id = p_challenge_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  IF v_rec.competitor_id <> v_uid THEN
    RAISE EXCEPTION 'Only the invited competitor can reject this challenge.';
  END IF;

  IF v_rec.status <> 'pending' THEN
    RAISE EXCEPTION 'Challenge is no longer pending.';
  END IF;

  UPDATE public.challenges
  SET status = 'rejected',
      updated_at = now()
  WHERE id = p_challenge_id;

  RETURN json_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_challenge(p_challenge_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_rec
  FROM public.challenges
  WHERE id = p_challenge_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  IF v_rec.creator_id <> v_uid AND v_rec.competitor_id <> v_uid THEN
    RAISE EXCEPTION 'Not authorized to cancel this challenge.';
  END IF;

  IF v_rec.status NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'Only pending or active challenges can be canceled.';
  END IF;

  UPDATE public.challenges
  SET status = 'canceled',
      updated_at = now()
  WHERE id = p_challenge_id;

  RETURN json_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.accept_challenge(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_challenge(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_challenge(UUID) TO authenticated;


-- #5 · Immutable chat_messages Contents + Receiver-Only Read RPC
DROP POLICY IF EXISTS "Users can update/delete own chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can update own chat status" ON public.chat_messages;
DROP POLICY IF EXISTS "Chat: sender or receiver select" ON public.chat_messages;
DROP POLICY IF EXISTS "Chat: sender insert" ON public.chat_messages;
DROP POLICY IF EXISTS "Chat: receiver mark read" ON public.chat_messages;

CREATE POLICY "Chat: sender or receiver select"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

CREATE POLICY "Chat: sender insert"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "Chat: receiver mark read"
  ON public.chat_messages
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = receiver_id);

CREATE OR REPLACE FUNCTION public.protect_chat_message_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
     OR NEW.content IS DISTINCT FROM OLD.content
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.file_url IS DISTINCT FROM OLD.file_url THEN
    RAISE EXCEPTION 'Chat message contents are immutable.';
  END IF;

  IF NEW.is_read IS DISTINCT FROM OLD.is_read AND auth.uid() <> OLD.receiver_id THEN
    RAISE EXCEPTION 'Only the receiver can mark messages as read.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_protect_chat_message_immutability ON public.chat_messages;
CREATE TRIGGER tr_protect_chat_message_immutability
  BEFORE UPDATE ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.protect_chat_message_immutability();

CREATE OR REPLACE FUNCTION public.mark_chat_messages_read(p_friend_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.chat_messages
  SET is_read = true
  WHERE sender_id = p_friend_id
    AND receiver_id = auth.uid()
    AND is_read = false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_chat_messages_read(UUID) TO authenticated;


-- #6 · Prevent Cross-User Notification Spoofing
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Enable insert for anon (admin panel)" ON public.notifications;
DROP POLICY IF EXISTS "Admin can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Notifications: valid relational or staff insert" ON public.notifications;

CREATE POLICY "Notifications: valid relational or staff insert"
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR public.is_teacher_or_admin()
    OR EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE (f.sender_id = auth.uid() AND f.receiver_id = user_id)
         OR (f.receiver_id = auth.uid() AND f.sender_id = user_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.challenges c
      WHERE (c.creator_id = auth.uid() AND c.competitor_id = user_id)
         OR (c.competitor_id = auth.uid() AND c.creator_id = user_id)
    )
  );

REVOKE ALL ON public.notifications FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;


-- #28 · Deduplicate & Enforce Unique Likes (post_id, user_id)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'likes') THEN
    -- Clean any pre-existing duplicates before adding constraint
    DELETE FROM public.likes a
    USING public.likes b
    WHERE a.ctid < b.ctid
      AND a.post_id = b.post_id
      AND a.user_id = b.user_id;

    ALTER TABLE public.likes
      DROP CONSTRAINT IF EXISTS likes_post_id_user_id_key;
    ALTER TABLE public.likes
      ADD CONSTRAINT likes_post_id_user_id_key UNIQUE (post_id, user_id);
  END IF;
END $$;
