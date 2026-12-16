begin;

create table if not exists public.super_admins (
  user_id uuid primary key references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.worker_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  worker_id uuid not null references public.workers(id) on delete restrict,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.worker_login_attempts (
  id bigint generated always as identity primary key,
  mobile_digest text not null check (mobile_digest ~ '^[0-9a-f]{64}$'),
  source_digest text not null check (source_digest ~ '^[0-9a-f]{64}$'),
  attempted_at timestamptz not null default now()
);

create index if not exists idx_worker_sessions_worker_expires
  on public.worker_sessions(worker_id, expires_at);
create index if not exists idx_worker_login_attempts_mobile_time
  on public.worker_login_attempts(mobile_digest, attempted_at);
create index if not exists idx_worker_login_attempts_source_time
  on public.worker_login_attempts(source_digest, attempted_at);
create index if not exists idx_worker_login_attempts_time
  on public.worker_login_attempts(attempted_at);

alter table public.shops enable row level security;
alter table public.workers enable row level security;
alter table public.attendance enable row level security;
alter table public.advances enable row level security;
alter table public.shop_holidays enable row level security;
alter table public.super_admins enable row level security;
alter table public.worker_sessions enable row level security;
alter table public.worker_login_attempts enable row level security;

revoke all privileges on table public.shops, public.workers, public.attendance,
  public.advances, public.shop_holidays
  from public, anon, authenticated;
revoke all privileges on table public.super_admins, public.worker_sessions,
  public.worker_login_attempts
  from public, anon, authenticated;

grant all privileges on table public.super_admins, public.worker_sessions,
  public.worker_login_attempts to service_role;
grant usage, select on sequence public.worker_login_attempts_id_seq to service_role;

alter table public.shops drop constraint if exists shops_owner_id_fkey;
alter table public.shops add constraint shops_owner_id_fkey
  foreign key (owner_id) references auth.users(id) on delete restrict;

alter table public.workers drop constraint if exists workers_shop_id_fkey;
alter table public.workers add constraint workers_shop_id_fkey
  foreign key (shop_id) references public.shops(id) on delete restrict;

alter table public.attendance drop constraint if exists attendance_shop_id_fkey;
alter table public.attendance add constraint attendance_shop_id_fkey
  foreign key (shop_id) references public.shops(id) on delete restrict;
alter table public.attendance drop constraint if exists attendance_worker_id_fkey;
alter table public.attendance add constraint attendance_worker_id_fkey
  foreign key (worker_id) references public.workers(id) on delete restrict;

alter table public.advances drop constraint if exists advances_shop_id_fkey;
alter table public.advances add constraint advances_shop_id_fkey
  foreign key (shop_id) references public.shops(id) on delete restrict;
alter table public.advances drop constraint if exists advances_worker_id_fkey;
alter table public.advances add constraint advances_worker_id_fkey
  foreign key (worker_id) references public.workers(id) on delete restrict;

alter table public.shop_holidays drop constraint if exists shop_holidays_shop_id_fkey;
alter table public.shop_holidays add constraint shop_holidays_shop_id_fkey
  foreign key (shop_id) references public.shops(id) on delete restrict;

drop policy if exists owners_select_own_shops on public.shops;
drop policy if exists owners_insert_own_shops on public.shops;
drop policy if exists owners_update_own_shops on public.shops;
drop policy if exists owners_delete_own_shops on public.shops;
create policy owners_select_own_shops on public.shops
  for select to authenticated using (owner_id = (select auth.uid()));
create policy owners_update_own_shops on public.shops
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists owners_manage_workers on public.workers;
drop policy if exists owners_select_own_workers on public.workers;
drop policy if exists owners_update_own_workers on public.workers;
drop policy if exists owners_select_own_attendance on public.attendance;
drop policy if exists owners_insert_own_attendance on public.attendance;
drop policy if exists owners_update_own_attendance on public.attendance;
drop policy if exists owners_manage_attendance on public.attendance;
drop policy if exists owners_select_own_advances on public.advances;
drop policy if exists owners_insert_own_advances on public.advances;
drop policy if exists owners_update_own_advances on public.advances;
drop policy if exists owners_manage_advances on public.advances;
drop policy if exists owners_select_own_holidays on public.shop_holidays;
drop policy if exists owners_insert_own_holidays on public.shop_holidays;
drop policy if exists owners_update_own_holidays on public.shop_holidays;
drop policy if exists owners_manage_holidays on public.shop_holidays;

create policy owners_select_own_workers on public.workers
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = workers.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_update_own_workers on public.workers
  for update to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = workers.shop_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = workers.shop_id and s.owner_id = (select auth.uid())
    )
  );

create policy owners_select_own_attendance on public.attendance
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = attendance.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_insert_own_attendance on public.attendance
  for insert to authenticated with check (
    exists (
      select 1 from public.shops s
      where s.id = attendance.shop_id and s.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.workers w
      where w.id = attendance.worker_id and w.shop_id = attendance.shop_id
    )
  );
create policy owners_update_own_attendance on public.attendance
  for update to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = attendance.shop_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = attendance.shop_id and s.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.workers w
      where w.id = attendance.worker_id and w.shop_id = attendance.shop_id
    )
  );

create policy owners_select_own_advances on public.advances
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = advances.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_insert_own_advances on public.advances
  for insert to authenticated with check (
    exists (
      select 1 from public.shops s
      where s.id = advances.shop_id and s.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.workers w
      where w.id = advances.worker_id and w.shop_id = advances.shop_id
    )
  );
create policy owners_update_own_advances on public.advances
  for update to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = advances.shop_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = advances.shop_id and s.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.workers w
      where w.id = advances.worker_id and w.shop_id = advances.shop_id
    )
  );

create policy owners_select_own_holidays on public.shop_holidays
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = shop_holidays.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_insert_own_holidays on public.shop_holidays
  for insert to authenticated with check (
    exists (
      select 1 from public.shops s
      where s.id = shop_holidays.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_update_own_holidays on public.shop_holidays
  for update to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = shop_holidays.shop_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = shop_holidays.shop_id and s.owner_id = (select auth.uid())
    )
  );

grant select, update (shop_name, business_type) on public.shops to authenticated;
grant select (
  id, shop_id, name, mobile, monthly_salary, per_day_rate, piece_rate,
  is_active, created_at, updated_at
) on public.workers to authenticated;
grant update (
  name, mobile, monthly_salary, per_day_rate, piece_rate, is_active
) on public.workers to authenticated;
grant select, insert (
  shop_id, worker_id, att_date, status, selfie_path, check_in_lat,
  check_in_lng, distance_meters, pieces_done, overtime_amt
), update (
  status, selfie_path, check_in_lat, check_in_lng, distance_meters,
  pieces_done, overtime_amt
) on public.attendance to authenticated;
grant select, insert (shop_id, worker_id, adv_date, amount, note),
  update (adv_date, amount, note) on public.advances to authenticated;
grant select, insert (shop_id, holiday_date, title, is_paid_holiday),
  update (holiday_date, title, is_paid_holiday)
  on public.shop_holidays to authenticated;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.super_admins sa
    where sa.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

create or replace function public.create_owner_shop_after_signup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop_name text;
  v_business_type text;
begin
  v_shop_name := left(btrim(coalesce(new.raw_user_meta_data ->> 'shop_name', '')), 120);
  if v_shop_name = '' then
    return new;
  end if;

  if exists (select 1 from public.super_admins sa where sa.user_id = new.id) then
    return new;
  end if;

  v_business_type := case
    when new.raw_user_meta_data ->> 'business_type' in ('shop', 'showroom', 'factory')
      then new.raw_user_meta_data ->> 'business_type'
    else 'shop'
  end;

  perform pg_advisory_xact_lock(pg_catalog.hashtextextended(new.id::text, 0));
  if not exists (select 1 from public.shops s where s.owner_id = new.id) then
    insert into public.shops (owner_id, shop_name, business_type)
    values (new.id, v_shop_name, v_business_type);
  end if;
  return new;
end;
$$;

revoke all on function public.create_owner_shop_after_signup() from public, anon, authenticated;

drop trigger if exists tallygo_create_owner_shop_after_signup on auth.users;
create trigger tallygo_create_owner_shop_after_signup
after insert on auth.users
for each row execute function public.create_owner_shop_after_signup();

create or replace function public.ensure_owner_shop()
returns table(id uuid, shop_name text, business_type text, plan_status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_id uuid := (select auth.uid());
  v_user_metadata jsonb;
  v_shop_name text;
  v_business_type text;
  v_shop_count integer;
begin
  if v_owner_id is null then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;

  if exists (select 1 from public.super_admins sa where sa.user_id = v_owner_id) then
    return;
  end if;

  select coalesce(u.raw_user_meta_data, '{}'::jsonb)
  into v_user_metadata
  from auth.users u
  where u.id = v_owner_id;

  select count(*) into v_shop_count
  from public.shops s
  where s.owner_id = v_owner_id;

  if v_shop_count > 1 then
    raise exception using errcode = 'P0001', message = 'Multiple workspaces are linked to this account.';
  end if;

  if v_shop_count = 0 then
    v_shop_name := left(btrim(coalesce(v_user_metadata ->> 'shop_name', '')), 120);
    if v_shop_name = '' then
      raise exception using errcode = 'P0001', message = 'No owner workspace is linked to this account.';
    end if;

    v_business_type := case
      when v_user_metadata ->> 'business_type' in ('shop', 'showroom', 'factory')
        then v_user_metadata ->> 'business_type'
      else 'shop'
    end;

    perform pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 0));
    if not exists (select 1 from public.shops s where s.owner_id = v_owner_id) then
      insert into public.shops (owner_id, shop_name, business_type)
      values (v_owner_id, v_shop_name, v_business_type);
    end if;
  end if;

  return query
  select s.id, s.shop_name, s.business_type, s.plan_status
  from public.shops s
  where s.owner_id = v_owner_id
  order by s.created_at
  limit 1;
end;
$$;

revoke all on function public.ensure_owner_shop() from public, anon;
grant execute on function public.ensure_owner_shop() to authenticated;

create or replace function public.authenticate_worker_pin(
  p_mobile text,
  p_pin text,
  p_mobile_digest text,
  p_source_digest text
)
returns table(outcome text, worker_id uuid, shop_id uuid, worker_name text, shop_name text)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_mobile text;
  v_mobile_attempts integer;
  v_source_attempts integer;
  v_match_count integer;
begin
  v_mobile := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
  if length(v_mobile) <> 10
    or p_pin is null
    or p_pin !~ '^[0-9]{4}$'
    or p_mobile_digest is null
    or p_mobile_digest !~ '^[0-9a-f]{64}$'
    or p_source_digest is null
    or p_source_digest !~ '^[0-9a-f]{64}$'
  then
    return query select 'invalid'::text, null::uuid, null::uuid, null::text, null::text;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('worker-mobile:' || p_mobile_digest, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('worker-source:' || p_source_digest, 0)
  );

  if pg_catalog.pg_try_advisory_xact_lock(1784213376145) then
    delete from public.worker_login_attempts
    where attempted_at < now() - interval '24 hours';
  end if;

  select
    count(*) filter (where a.mobile_digest = p_mobile_digest)::integer,
    count(*) filter (where a.source_digest = p_source_digest)::integer
  into v_mobile_attempts, v_source_attempts
  from public.worker_login_attempts a
  where a.attempted_at > now() - interval '15 minutes'
    and (a.mobile_digest = p_mobile_digest or a.source_digest = p_source_digest);

  if v_mobile_attempts >= 8 or v_source_attempts >= 40 then
    return query select 'rate_limited'::text, null::uuid, null::uuid, null::text, null::text;
    return;
  end if;

  select count(*)::integer
  into v_match_count
  from public.workers w
  where w.mobile = v_mobile
    and w.is_active
    and w.pin_hash = crypt(p_pin, w.pin_hash);

  if v_match_count = 1 then
    return query
    select 'authenticated'::text, w.id, w.shop_id, w.name, s.shop_name
    from public.workers w
    join public.shops s on s.id = w.shop_id
    where w.mobile = v_mobile
      and w.is_active
      and w.pin_hash = crypt(p_pin, w.pin_hash);
    return;
  end if;

  insert into public.worker_login_attempts (mobile_digest, source_digest)
  values (p_mobile_digest, p_source_digest);

  return query select 'invalid'::text, null::uuid, null::uuid, null::text, null::text;
end;
$$;

revoke all on function public.authenticate_worker_pin(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.authenticate_worker_pin(text, text, text, text)
  to service_role;
drop function if exists public.verify_worker_pin(text, text);

create or replace function public.delete_expired_selfies()
returns integer
language sql
security definer
set search_path = storage, public, pg_temp
as $$
  with deleted as (
    delete from storage.objects
    where bucket_id = 'selfies'
      and created_at < now() - interval '45 days'
    returning 1
  )
  select count(*)::integer from deleted;
$$;

revoke all on function public.delete_expired_selfies() from public, anon, authenticated;
grant execute on function public.delete_expired_selfies() to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('selfies', 'selfies', false, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
commit;
