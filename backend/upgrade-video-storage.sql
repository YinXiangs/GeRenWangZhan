-- Existing sites: run once in the Supabase SQL editor (safe to repeat).
-- Keeps the bucket private and leaves all records, media and access policies intact.
-- The legacy `images` array stores ordered image and video storage keys alike.
begin;
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/webm']
where id = 'journal-media';
commit;
