-- Sillage: fragrance photos.
-- The fragrance row records which photo is current (photo_id) and where it came from. The image
-- itself is a file in the private "photos" bucket at <user_id>/<photo_id>. Photos are never edited:
-- a new photo gets a new id, so two devices can't conflict over one file.

alter table public.fragrances
  add column photo_id     uuid,
  add column photo_credit text check (char_length(photo_credit) <= 300),
  add column photo_source text check (char_length(photo_source) <= 1000 and photo_source ~ '^https://[^[:space:]]+$');

-- Private bucket: nothing is publicly readable. 3 MB per file; processed photos are far smaller.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Each user can only touch files under a folder named after their own id.
create policy "photos: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "photos: add own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "photos: replace own" on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "photos: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
