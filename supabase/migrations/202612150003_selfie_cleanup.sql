insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('selfies', 'selfies', false, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "owners_upload_own_selfies" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'selfies'
    and auth.uid() is not null
  );

create policy "owners_read_own_selfies" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'selfies'
    and auth.uid() is not null
  );

create or replace function public.delete_expired_selfies()
returns integer
language sql
security definer
set search_path = storage, public
as $$
  with deleted as (
    delete from storage.objects
    where bucket_id = 'selfies'
      and created_at < now() - interval '45 days'
    returning 1
  )
  select count(*)::integer from deleted;
$$;

revoke all on function public.delete_expired_selfies() from public;
