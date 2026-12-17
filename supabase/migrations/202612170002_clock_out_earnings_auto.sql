begin;

create extension if not exists pg_cron;

alter table public.attendance
  add column if not exists check_out_lat double precision,
  add column if not exists check_out_lng double precision,
  add column if not exists worked_minutes integer check (worked_minutes >= 0),
  add column if not exists early_leave_minutes integer not null default 0
    check (early_leave_minutes >= 0),
  add column if not exists earned_amount numeric(12,2)
    check (earned_amount >= 0),
  add column if not exists auto_clock_out boolean not null default false;

grant select (
  check_out_lat, check_out_lng, worked_minutes, early_leave_minutes,
  earned_amount, auto_clock_out
) on public.attendance to authenticated;
grant insert (
  check_out_lat, check_out_lng, worked_minutes, early_leave_minutes,
  earned_amount, auto_clock_out
) on public.attendance to authenticated;
grant update (
  check_out_lat, check_out_lng, worked_minutes, early_leave_minutes,
  earned_amount, auto_clock_out
) on public.attendance to authenticated;

create or replace function public.auto_clock_out_missed_workers()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_record record;
  v_shift_end_at timestamptz;
  v_auto_clock_out_at timestamptz;
  v_worked_minutes integer;
  v_salary_divisor numeric;
  v_daily_earnings numeric;
  v_updated integer := 0;
begin
  for v_record in
    select
      a.id,
      a.att_date,
      a.check_in_time,
      w.monthly_salary,
      s.shift_start,
      s.shift_end,
      s.salary_basis
    from public.attendance a
    join public.workers w on w.id = a.worker_id and w.shop_id = a.shop_id
    join public.shops s on s.id = a.shop_id
    where a.status = 'present'
      and a.check_out_time is null
      and a.auto_clock_out = false
      and s.shift_start is not null
      and s.shift_end is not null
      and (
        (
          a.att_date + s.shift_end
          + case when s.shift_end <= s.shift_start then interval '1 day' else interval '0' end
        ) at time zone 'Asia/Kolkata'
      ) + interval '180 minutes' <= now()
    order by a.att_date, a.id
    for update of a skip locked
  loop
    v_shift_end_at := (
      v_record.att_date + v_record.shift_end
      + case when v_record.shift_end <= v_record.shift_start then interval '1 day' else interval '0' end
    ) at time zone 'Asia/Kolkata';
    v_auto_clock_out_at := v_shift_end_at + interval '180 minutes';
    v_worked_minutes := greatest(
      0,
      floor(extract(epoch from (v_auto_clock_out_at - v_record.check_in_time)) / 60)::integer
    );
    v_salary_divisor := case
      when v_record.salary_basis = 'actual' then
        extract(day from (date_trunc('month', v_record.att_date::timestamp) + interval '1 month - 1 day'))
      else 30
    end;
    v_daily_earnings := case
      when v_salary_divisor > 0 then round(v_record.monthly_salary / v_salary_divisor, 2)
      else 0
    end;

    update public.attendance
    set check_out_time = v_auto_clock_out_at,
      check_out_lat = null,
      check_out_lng = null,
      selfie_out_path = null,
      worked_minutes = v_worked_minutes,
      early_leave_minutes = 0,
      earned_amount = v_daily_earnings,
      auto_clock_out = true,
      overtime_minutes = 0,
      overtime_amt = 0
    where id = v_record.id
      and check_out_time is null;

    if found then
      v_updated := v_updated + 1;
    end if;
  end loop;

  return v_updated;
end;
$$;

revoke all on function public.auto_clock_out_missed_workers()
  from public, anon, authenticated;
grant execute on function public.auto_clock_out_missed_workers()
  to service_role;

create or replace function public.record_worker_clock_out(
  p_attendance_id uuid,
  p_cutoff_at timestamptz,
  p_check_out_time timestamptz,
  p_check_out_lat double precision,
  p_check_out_lng double precision,
  p_selfie_out_path text,
  p_worked_minutes integer,
  p_early_leave_minutes integer,
  p_earned_amount numeric,
  p_overtime_minutes integer,
  p_overtime_amount numeric
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attendance_id uuid;
begin
  select id
  into v_attendance_id
  from public.attendance
  where id = p_attendance_id
    and check_out_time is null
  for update;

  if not found or p_cutoff_at <= clock_timestamp() or p_check_out_time >= p_cutoff_at then
    return;
  end if;

  return query
  update public.attendance
  set check_out_time = p_check_out_time,
    check_out_lat = p_check_out_lat,
    check_out_lng = p_check_out_lng,
    selfie_out_path = p_selfie_out_path,
    worked_minutes = p_worked_minutes,
    early_leave_minutes = p_early_leave_minutes,
    earned_amount = p_earned_amount,
    auto_clock_out = false,
    overtime_minutes = p_overtime_minutes,
    overtime_amt = p_overtime_amount
  where id = v_attendance_id
  returning *;
end;
$$;

revoke all on function public.record_worker_clock_out(
  uuid, timestamptz, timestamptz, double precision, double precision,
  text, integer, integer, numeric, integer, numeric
) from public, anon, authenticated;
grant execute on function public.record_worker_clock_out(
  uuid, timestamptz, timestamptz, double precision, double precision,
  text, integer, integer, numeric, integer, numeric
) to service_role;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'tallygo_auto_clock_out_missed'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'tallygo_auto_clock_out_missed',
    '* * * * *',
    'select public.auto_clock_out_missed_workers();'
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
