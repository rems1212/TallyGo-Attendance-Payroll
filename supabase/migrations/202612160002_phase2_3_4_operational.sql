begin;

create extension if not exists pgcrypto;
create extension if not exists pg_cron;

grant select (
  id, owner_id, shop_name, business_type, shift_start, shift_end,
  location_mode, shop_lat, shop_lng, salary_basis, plan_status,
  trial_ends_at, created_at, updated_at
) on public.shops to authenticated;
grant update (
  shop_name, business_type, shift_start, shift_end, location_mode,
  shop_lat, shop_lng, salary_basis
) on public.shops to authenticated;

create or replace function public.upsert_worker(
  p_worker_id uuid,
  p_name text,
  p_mobile text,
  p_pin text,
  p_monthly_salary numeric,
  p_piece_rate numeric,
  p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_owner_id uuid := (select auth.uid());
  v_shop_id uuid;
  v_worker_id uuid;
  v_mobile text := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_salary numeric := coalesce(p_monthly_salary, 0);
  v_piece_rate numeric := coalesce(p_piece_rate, 0);
begin
  if v_owner_id is null or exists (select 1 from public.super_admins sa where sa.user_id = v_owner_id) then
    raise exception using errcode = '42501', message = 'Owner authentication required.';
  end if;

  select s.id into v_shop_id
  from public.shops s
  where s.owner_id = v_owner_id
  limit 1;
  if v_shop_id is null then
    raise exception using errcode = '42501', message = 'Owner workspace not found.';
  end if;
  if v_name = '' or length(v_mobile) <> 10 or p_pin is null or p_pin !~ '^[0-9]{4}$'
    or v_salary < 0 or v_piece_rate < 0
  then
    raise exception using errcode = '22023', message = 'Enter a valid worker name, 10-digit mobile number and 4-digit PIN.';
  end if;

  if p_worker_id is null then
    insert into public.workers (
      shop_id, name, mobile, pin_hash, monthly_salary,
      per_day_rate, piece_rate, is_active
    )
    values (
      v_shop_id, v_name, v_mobile,
      crypt(p_pin, gen_salt('bf')),
      v_salary,
      case
        when (select salary_basis from public.shops where id = v_shop_id) = 'actual'
          then v_salary / extract(day from date_trunc('month', current_date) + interval '1 month - 1 day')
        else v_salary / 30
      end,
      v_piece_rate,
      coalesce(p_is_active, true)
    )
    returning id into v_worker_id;
  else
    select w.id into v_worker_id
    from public.workers w
    where w.id = p_worker_id and w.shop_id = v_shop_id;
    if v_worker_id is null then
      raise exception using errcode = '42501', message = 'Worker not found in this workspace.';
    end if;

    update public.workers w
    set name = v_name,
      mobile = v_mobile,
      pin_hash = crypt(p_pin, gen_salt('bf')),
      monthly_salary = v_salary,
      per_day_rate = case
        when (select salary_basis from public.shops where id = v_shop_id) = 'actual'
          then v_salary / extract(day from date_trunc('month', current_date) + interval '1 month - 1 day')
        else v_salary / 30
      end,
      piece_rate = v_piece_rate,
      is_active = coalesce(p_is_active, true),
      updated_at = now()
    where w.id = v_worker_id;
  end if;

  return v_worker_id;
end;
$$;

revoke all on function public.upsert_worker(uuid, text, text, text, numeric, numeric, boolean)
  from public, anon, authenticated;
grant execute on function public.upsert_worker(uuid, text, text, text, numeric, numeric, boolean)
  to authenticated;

create or replace function public.prepare_shop_holidays(p_days_ahead integer default 365)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_id uuid := (select auth.uid());
  v_shop_id uuid;
  v_day date;
  v_end_date date := current_date + least(greatest(coalesce(p_days_ahead, 365), 0), 730);
  v_count integer := 0;
begin
  if v_owner_id is null then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;
  select s.id into v_shop_id
  from public.shops s
  where s.owner_id = v_owner_id
  limit 1;
  if v_shop_id is null then
    raise exception using errcode = '42501', message = 'Owner workspace not found.';
  end if;

  v_day := current_date;
  while v_day <= v_end_date loop
    if extract(dow from v_day) = 0 then
      insert into public.shop_holidays (shop_id, holiday_date, title, is_paid_holiday)
      values (v_shop_id, v_day, 'Sunday', true)
      on conflict (shop_id, holiday_date) do nothing;
      v_count := v_count + 1;
    end if;
    v_day := v_day + 1;
  end loop;

  for v_day in
    select make_date(year_value, holiday.month_value, holiday.day_value)
    from generate_series(
      extract(year from current_date)::integer,
      extract(year from v_end_date)::integer
    ) as years(year_value)
    cross join (values (1, 26), (8, 15), (10, 2)) as holiday(month_value, day_value)
    where make_date(year_value, holiday.month_value, holiday.day_value) between current_date and v_end_date
  loop
    insert into public.shop_holidays (shop_id, holiday_date, title, is_paid_holiday)
    values (
      v_shop_id,
      v_day,
      case
        when extract(month from v_day) = 1 then 'Republic Day'
        when extract(month from v_day) = 8 then 'Independence Day'
        else 'Gandhi Jayanti'
      end,
      true
    )
    on conflict (shop_id, holiday_date) do nothing;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.prepare_shop_holidays(integer) from public, anon, authenticated;
grant execute on function public.prepare_shop_holidays(integer) to authenticated;

create or replace function public.list_super_admin_shops()
returns table(
  id uuid,
  shop_name text,
  business_type text,
  owner_id uuid,
  plan_status text,
  trial_ends_at timestamptz,
  worker_count bigint,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.shop_name, s.business_type, s.owner_id, s.plan_status,
    s.trial_ends_at, count(w.id), s.created_at
  from public.shops s
  left join public.workers w on w.shop_id = s.id
  where exists (
    select 1 from public.super_admins sa
    where sa.user_id = (select auth.uid())
  )
    and (select auth.jwt() ->> 'aal') = 'aal2'
  group by s.id
  order by s.created_at desc;
$$;

revoke all on function public.list_super_admin_shops() from public, anon;
grant execute on function public.list_super_admin_shops() to authenticated;

create or replace function public.set_super_admin_shop_status(
  p_shop_id uuid,
  p_plan_status text,
  p_trial_ends_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.super_admins sa
    where sa.user_id = (select auth.uid())
  ) or coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2' then
    raise exception using errcode = '42501', message = 'Super Admin authentication required.';
  end if;
  if p_plan_status not in ('trial', 'active', 'suspended') then
    raise exception using errcode = '22023', message = 'Invalid plan status.';
  end if;

  update public.shops
  set plan_status = p_plan_status,
    trial_ends_at = p_trial_ends_at,
    updated_at = now()
  where id = p_shop_id;
  return found;
end;
$$;

revoke all on function public.set_super_admin_shop_status(uuid, text, timestamptz) from public, anon;
grant execute on function public.set_super_admin_shop_status(uuid, text, timestamptz) to authenticated;

do $$
begin
  if not exists (
    select 1
    from cron.job
    where jobname = 'tallygo_delete_expired_selfies'
  ) then
    perform cron.schedule(
      'tallygo_delete_expired_selfies',
      '15 3 * * *',
      'select public.delete_expired_selfies();'
    );
  end if;
exception when undefined_table then
  null;
end;
$$;

notify pgrst, 'reload schema';
commit;
