-- Create the badges table
CREATE TABLE IF NOT EXISTS public.badges (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    
    -- Ensure a user can only have one of each badge type
    UNIQUE(user_id, type)
);

-- Enable Row Level Security
ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;

-- Allow users to view all badges (public recognition)
CREATE POLICY "Public badges are viewable by everyone" 
ON public.badges FOR SELECT 
USING (true);

-- Allow users to insert their own badges
CREATE POLICY "Users can insert their own badges" 
ON public.badges FOR INSERT 
WITH CHECK (auth.uid() = user_id);

-- Allow users to update their own badges (if needed, though badges are usually static)
CREATE POLICY "Users can update their own badges" 
ON public.badges FOR UPDATE 
USING (auth.uid() = user_id);

-- Index for faster lookups
CREATE INDEX IF NOT EXISTS badges_user_id_idx ON public.badges (user_id);
