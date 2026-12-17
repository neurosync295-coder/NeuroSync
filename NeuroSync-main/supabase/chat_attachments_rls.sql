-- ==============================================================================
-- NeuroSync Chat Attachments Storage Bucket & RLS Policies (#14)
-- Restricts chat-attachments uploads to 5MB, allowed image/PDF MIMEs,
-- and authenticated users uploading inside their own conversation prefix.
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'chat-attachments',
    'chat-attachments',
    false,
    5242880, -- 5MB limit
    ARRAY['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Chat attachments: authenticated upload own path" ON storage.objects;
DROP POLICY IF EXISTS "Chat attachments: participants read" ON storage.objects;

-- Only authenticated users can upload into folders prefixed with their own user UUID
CREATE POLICY "Chat attachments: authenticated upload own path"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'chat-attachments'
        AND split_part(name, '_', 1) = auth.uid()::text
    );

-- Only participants in the <uid1>_<uid2> folder can download/read attachments
CREATE POLICY "Chat attachments: participants read"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'chat-attachments'
        AND (
            split_part(split_part(name, '/', 1), '_', 1) = auth.uid()::text
            OR split_part(split_part(name, '/', 1), '_', 2) = auth.uid()::text
        )
    );
