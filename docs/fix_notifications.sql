-- Create notifications table if it doesn't exist
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    type TEXT,
    data JSONB DEFAULT '{}',
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Enable RLS
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Remove existing policies if any (to avoid conflicts)
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Admin can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Enable insert for anon (admin panel)" ON public.notifications;
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;

-- Create Policies (authenticated + relational ownership only)
CREATE POLICY "Users can view own notifications" ON public.notifications
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Notifications: valid relational or staff insert" ON public.notifications;
CREATE POLICY "Notifications: valid relational or staff insert" ON public.notifications
    FOR INSERT TO authenticated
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

CREATE POLICY "Users can update own notifications" ON public.notifications
    FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.notifications FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
