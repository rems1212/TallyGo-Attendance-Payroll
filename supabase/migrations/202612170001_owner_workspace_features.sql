begin;

alter table public.shops
  add column if not exists shift_hours numeric(5,2) not null default 8
    check (shift_hours > 0 and shift_hours <= 24),
  add column if not exists late_allowance_minutes integer not null default 30
    check (late_allowance_minutes >= 0 and late_allowance_minutes <= 240),
  add column if not exists overtime_grace_minutes integer not null default 30
    check (overtime_grace_minutes >= 0 and overtime_grace_minutes <= 240);

alter table public.attendance
  add column if not exists check_out_time timestamptz,
  add column if not exists selfie_out_path text,
  add column if not exists overtime_minutes integer not null default 0
    check (overtime_minutes >= 0);

grant select (
  id, owner_id, shop_name, business_type, shift_start, shift_end,
  shift_hours, late_allowance_minutes, overtime_grace_minutes,
  location_mode, shop_lat, shop_lng, salary_basis, plan_status,
  trial_ends_at, created_at, updated_at
) on public.shops to authenticated;
grant update (
  shop_name, business_type, shift_start, shift_end, shift_hours,
  late_allowance_minutes, overtime_grace_minutes, location_mode,
  salary_basis, shop_lat, shop_lng
) on public.shops to authenticated;

grant select, insert (
  shop_id, worker_id, att_date, check_in_time, check_out_time, status,
  selfie_path, selfie_out_path, check_in_lat, check_in_lng,
  distance_meters, pieces_done, overtime_minutes, overtime_amt
), update (
  att_date, check_in_time, check_out_time, status, selfie_path,
  selfie_out_path, pieces_done, overtime_minutes, overtime_amt
), delete on public.attendance to authenticated;

drop policy if exists owners_delete_own_attendance on public.attendance;
create policy owners_delete_own_attendance on public.attendance
  for delete to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = attendance.shop_id and s.owner_id = (select auth.uid())
    )
  );

create table if not exists public.qr_codes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 100),
  content text not null check (length(btrim(content)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_qr_codes_shop_created
  on public.qr_codes(shop_id, created_at desc);
alter table public.qr_codes enable row level security;
revoke all privileges on table public.qr_codes from public, anon, authenticated;
grant select, insert (shop_id, title, content),
  update (title, content), delete on public.qr_codes to authenticated;

create policy owners_select_own_qr_codes on public.qr_codes
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = qr_codes.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_insert_own_qr_codes on public.qr_codes
  for insert to authenticated with check (
    exists (
      select 1 from public.shops s
      where s.id = qr_codes.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_update_own_qr_codes on public.qr_codes
  for update to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = qr_codes.shop_id and s.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.shops s
      where s.id = qr_codes.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_delete_own_qr_codes on public.qr_codes
  for delete to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = qr_codes.shop_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists owners_read_own_selfies on storage.objects;
drop policy if exists owners_upload_own_selfies on storage.objects;
drop policy if exists owners_read_own_shop_selfies on storage.objects;
create policy owners_read_own_shop_selfies on storage.objects
  for select to authenticated using (
    bucket_id = 'selfies'
    and exists (
      select 1 from public.shops s
      where s.id::text = (storage.foldername(name))[1]
        and s.owner_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
commit;
