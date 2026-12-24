begin;

create table if not exists public.billing_offer_config (
  singleton boolean primary key default true check (singleton),
  founding_slots_total integer not null default 10 check (founding_slots_total >= 0),
  founding_slots_claimed integer not null default 0 check (founding_slots_claimed >= 0),
  shop_worker_band text not null default '2-5',
  shop_mrp_amount numeric(12,2) not null default 699 check (shop_mrp_amount > 0),
  shop_founding_amount numeric(12,2) not null default 499 check (shop_founding_amount > 0),
  showroom_worker_band text not null default '5-12',
  showroom_mrp_amount numeric(12,2) not null default 1499 check (showroom_mrp_amount > 0),
  showroom_founding_amount numeric(12,2) not null default 1199 check (showroom_founding_amount > 0),
  factory_worker_band text not null default '12+',
  factory_mrp_amount numeric(12,2) not null default 2999 check (factory_mrp_amount > 0),
  factory_founding_amount numeric(12,2) not null default 2499 check (factory_founding_amount > 0),
  payment_instructions text not null default '',
  support_contact text not null default '',
  updated_at timestamptz not null default now(),
  constraint billing_offer_slots_not_over_claimed
    check (founding_slots_claimed <= founding_slots_total)
);

insert into public.billing_offer_config (singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.billing_offer_config enable row level security;
revoke all on public.billing_offer_config from public, anon, authenticated;
grant all on public.billing_offer_config to service_role;

alter table public.shops
  add column if not exists account_type text,
  add column if not exists worker_band text,
  add column if not exists mrp_amount numeric(12,2),
  add column if not exists monthly_amount numeric(12,2),
  add column if not exists is_founding_offer boolean not null default false,
  add column if not exists is_founding_offer_eligible boolean not null default false,
  add column if not exists plan_activated_at timestamptz,
  add column if not exists trial_starts_at timestamptz,
  add column if not exists current_period_end timestamptz,
  add column if not exists billing_status text,
  add column if not exists suspended_reason text,
  add column if not exists suspended_at timestamptz,
  add column if not exists deleted_requested_at timestamptz;

update public.shops
set account_type = case
      when business_type in ('shop', 'showroom', 'factory') then business_type
      else 'shop'
    end,
    trial_starts_at = coalesce(trial_starts_at, created_at),
    trial_ends_at = coalesce(trial_ends_at, created_at + interval '10 days'),
    billing_status = coalesce(billing_status, case plan_status
      when 'active' then 'active'
      when 'suspended' then 'suspended'
      else 'trial'
    end),
    current_period_end = case
      when plan_status = 'active' and current_period_end is null then now() + interval '30 days'
      else current_period_end
    end;

update public.shops shop
set worker_band = case shop.account_type
      when 'showroom' then config.showroom_worker_band
      when 'factory' then config.factory_worker_band
      else config.shop_worker_band
    end,
    mrp_amount = case shop.account_type
      when 'showroom' then config.showroom_mrp_amount
      when 'factory' then config.factory_mrp_amount
      else config.shop_mrp_amount
    end,
    monthly_amount = case shop.account_type
      when 'showroom' then config.showroom_founding_amount
      when 'factory' then config.factory_founding_amount
      else config.shop_founding_amount
    end,
    is_founding_offer_eligible = config.founding_slots_claimed < config.founding_slots_total
      and shop.plan_activated_at is null
from public.billing_offer_config config
where config.singleton;

alter table public.shops
  alter column account_type set default 'shop',
  alter column account_type set not null,
  alter column trial_starts_at set default now(),
  alter column trial_starts_at set not null,
  alter column trial_ends_at set default (now() + interval '10 days'),
  alter column trial_ends_at set not null,
  alter column worker_band set default '2-5',
  alter column worker_band set not null,
  alter column mrp_amount set default 699,
  alter column mrp_amount set not null,
  alter column monthly_amount set default 499,
  alter column monthly_amount set not null,
  alter column billing_status set default 'trial',
  alter column billing_status set not null;

alter table public.shops
  drop constraint if exists shops_account_type_check,
  drop constraint if exists shops_billing_status_check;
alter table public.shops
  add constraint shops_account_type_check
    check (account_type in ('shop', 'showroom', 'factory')),
  add constraint shops_billing_status_check
    check (billing_status in ('trial', 'active', 'pending_verification', 'expired', 'suspended', 'pending_delete'));

create or replace function public.initialize_shop_billing_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  config public.billing_offer_config%rowtype;
  next_type text;
begin
  next_type := case
    when new.business_type in ('shop', 'showroom', 'factory') then new.business_type
    else 'shop'
  end;
  select * into config from public.billing_offer_config where singleton;

  if tg_op = 'UPDATE' and new.business_type is distinct from old.business_type then
    if old.plan_activated_at is not null then
      raise exception using errcode = '42501', message = 'Paid plan type changes require Super Admin approval.';
    end if;
    new.account_type := next_type;
    new.worker_band := case next_type
      when 'showroom' then config.showroom_worker_band
      when 'factory' then config.factory_worker_band
      else config.shop_worker_band
    end;
    new.mrp_amount := case next_type
      when 'showroom' then config.showroom_mrp_amount
      when 'factory' then config.factory_mrp_amount
      else config.shop_mrp_amount
    end;
    new.is_founding_offer_eligible := config.founding_slots_claimed < config.founding_slots_total;
    new.monthly_amount := case
      when new.is_founding_offer_eligible then case next_type
        when 'showroom' then config.showroom_founding_amount
        when 'factory' then config.factory_founding_amount
        else config.shop_founding_amount
      end
      else new.mrp_amount
    end;
  elsif tg_op = 'INSERT' then
    new.account_type := next_type;
    new.worker_band := case next_type
      when 'showroom' then config.showroom_worker_band
      when 'factory' then config.factory_worker_band
      else config.shop_worker_band
    end;
    new.mrp_amount := case next_type
      when 'showroom' then config.showroom_mrp_amount
      when 'factory' then config.factory_mrp_amount
      else config.shop_mrp_amount
    end;
    new.is_founding_offer_eligible := config.founding_slots_claimed < config.founding_slots_total;
    new.monthly_amount := case
      when new.is_founding_offer_eligible then case next_type
        when 'showroom' then config.showroom_founding_amount
        when 'factory' then config.factory_founding_amount
        else config.shop_founding_amount
      end
      else new.mrp_amount
    end;
    new.trial_starts_at := coalesce(new.trial_starts_at, new.created_at, now());
    new.trial_ends_at := coalesce(new.trial_ends_at, new.trial_starts_at + interval '10 days');
    new.billing_status := coalesce(new.billing_status, 'trial');
  end if;
  return new;
end;
$$;

revoke all on function public.initialize_shop_billing_fields() from public, anon, authenticated;

drop trigger if exists initialize_shop_billing_fields on public.shops;
create trigger initialize_shop_billing_fields
before insert or update of business_type on public.shops
for each row execute function public.initialize_shop_billing_fields();

create table if not exists public.payment_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  organization_name_snapshot text not null,
  submitted_by uuid references auth.users(id) on delete set null,
  plan_tier text not null check (plan_tier in ('shop', 'showroom', 'factory')),
  quoted_amount numeric(12,2) not null check (quoted_amount > 0),
  mrp_amount numeric(12,2) not null check (mrp_amount > 0),
  is_founding_rate boolean not null default false,
  utr_reference text not null check (length(utr_reference) between 6 and 80),
  payment_date date not null,
  proof_url text check (proof_url is null or (proof_url ~* '^https://[^[:space:]]+$' and length(proof_url) <= 2048)),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_payment_submissions_utr_unique
  on public.payment_submissions (lower(utr_reference));
create unique index if not exists idx_payment_submissions_one_pending_per_shop
  on public.payment_submissions (organization_id)
  where status = 'pending';
create index if not exists idx_payment_submissions_pending
  on public.payment_submissions (status, created_at desc);
create index if not exists idx_payment_submissions_shop
  on public.payment_submissions (organization_id, created_at desc);

create table if not exists public.billing_audit_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid,
  organization_name_snapshot text,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_billing_audit_log_created
  on public.billing_audit_log (created_at desc);
create index if not exists idx_billing_audit_log_organization
  on public.billing_audit_log (organization_id, created_at desc);

insert into public.billing_audit_log (
  organization_id, organization_name_snapshot, action, metadata
)
select shop.id, shop.shop_name, 'billing_fields_backfilled',
  jsonb_build_object(
    'billing_status', shop.billing_status,
    'trial_starts_at', shop.trial_starts_at,
    'trial_ends_at', shop.trial_ends_at,
    'transition_period_end', shop.current_period_end
  )
from public.shops shop;

create table if not exists public.billing_deletion_jobs (
  organization_id uuid primary key,
  organization_name_snapshot text not null,
  owner_user_id uuid,
  requested_by uuid references auth.users(id) on delete set null,
  reason text not null,
  status text not null default 'pending'
    check (status in ('pending', 'data_removed', 'auth_cleanup_failed', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payment_submissions enable row level security;
alter table public.billing_audit_log enable row level security;
alter table public.billing_deletion_jobs enable row level security;
revoke all on public.payment_submissions, public.billing_audit_log, public.billing_deletion_jobs
  from public, anon, authenticated;
grant select on public.payment_submissions to authenticated;
grant all on public.payment_submissions, public.billing_audit_log, public.billing_deletion_jobs
  to service_role;

create or replace function public.is_super_admin_aal2()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.super_admins admin_account
    where admin_account.user_id = (select auth.uid())
  ) and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;

revoke all on function public.is_super_admin_aal2() from public, anon;
grant execute on function public.is_super_admin_aal2() to authenticated;

create or replace function public.billing_require_super_admin()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_super_admin_aal2() then
    raise exception using errcode = '42501', message = 'Verified Super Admin access required.';
  end if;
end;
$$;

revoke all on function public.billing_require_super_admin() from public, anon, authenticated;

create or replace function public.is_shop_owner(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.shops shop
    where shop.id = p_shop_id
      and shop.owner_id = (select auth.uid())
  );
$$;

revoke all on function public.is_shop_owner(uuid) from public, anon;
grant execute on function public.is_shop_owner(uuid) to authenticated;

create policy owners_read_own_payment_submissions
  on public.payment_submissions
  for select to authenticated
  using (public.is_shop_owner(organization_id));

create or replace function public.shop_is_operational(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.shops shop
    where shop.id = p_shop_id
      and shop.owner_id = (select auth.uid())
      and (
        (shop.billing_status = 'trial' and now() <= shop.trial_ends_at)
        or (shop.billing_status = 'active' and now() <= shop.current_period_end)
        or (
          shop.billing_status = 'pending_verification'
          and (
            (shop.plan_activated_at is not null and now() <= shop.current_period_end)
            or (shop.plan_activated_at is null and now() <= shop.trial_ends_at)
          )
        )
      )
  );
$$;

revoke all on function public.shop_is_operational(uuid) from public, anon;
grant execute on function public.shop_is_operational(uuid) to authenticated;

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

  select shop.id into v_shop_id
  from public.shops shop
  where shop.owner_id = v_owner_id
  limit 1;
  if v_shop_id is null then
    raise exception using errcode = '42501', message = 'Owner workspace not found.';
  end if;
  if not public.shop_is_operational(v_shop_id) then
    raise exception using errcode = '42501', message = 'Workspace subscription does not allow operational changes.';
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
    select worker.id into v_worker_id
    from public.workers worker
    where worker.id = p_worker_id and worker.shop_id = v_shop_id;
    if v_worker_id is null then
      raise exception using errcode = '42501', message = 'Worker not found in this workspace.';
    end if;

    update public.workers worker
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
    where worker.id = v_worker_id;
  end if;

  return v_worker_id;
end;
$$;

revoke all on function public.upsert_worker(uuid, text, text, text, numeric, numeric, boolean)
  from public, anon;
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
  select shop.id into v_shop_id
  from public.shops shop
  where shop.owner_id = v_owner_id
  limit 1;
  if v_shop_id is null then
    raise exception using errcode = '42501', message = 'Owner workspace not found.';
  end if;
  if not public.shop_is_operational(v_shop_id) then
    raise exception using errcode = '42501', message = 'Workspace subscription does not allow operational changes.';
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

revoke all on function public.prepare_shop_holidays(integer) from public, anon;
grant execute on function public.prepare_shop_holidays(integer) to authenticated;

create or replace function public.guard_shop_billing_fields()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  table_owner text;
begin
  select pg_get_userbyid(class.relowner)
  into table_owner
  from pg_class class
  where class.oid = 'public.shops'::regclass;

  if current_user::text = table_owner or current_user = 'service_role' then
    return new;
  end if;

  if row(
    new.account_type, new.worker_band, new.mrp_amount, new.monthly_amount,
    new.is_founding_offer, new.is_founding_offer_eligible, new.plan_activated_at,
    new.trial_starts_at, new.trial_ends_at, new.current_period_end,
    new.billing_status, new.suspended_reason, new.suspended_at, new.deleted_requested_at
  ) is distinct from row(
    old.account_type, old.worker_band, old.mrp_amount, old.monthly_amount,
    old.is_founding_offer, old.is_founding_offer_eligible, old.plan_activated_at,
    old.trial_starts_at, old.trial_ends_at, old.current_period_end,
    old.billing_status, old.suspended_reason, old.suspended_at, old.deleted_requested_at
  ) then
    raise exception using errcode = '42501', message = 'Billing fields can only be changed through approved billing controls.';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_shop_billing_fields() from public, anon, authenticated;
drop trigger if exists zz_guard_shop_billing_fields on public.shops;
create trigger zz_guard_shop_billing_fields
before update on public.shops
for each row execute function public.guard_shop_billing_fields();

drop policy if exists billing_gate_shop_read on public.shops;
create policy billing_gate_shop_read
  on public.shops as restrictive
  for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists billing_gate_shop_update on public.shops;
create policy billing_gate_shop_update
  on public.shops as restrictive
  for update to authenticated
  using (public.shop_is_operational(id))
  with check (public.shop_is_operational(id));

drop policy if exists billing_gate_workers on public.workers;
create policy billing_gate_workers
  on public.workers as restrictive
  for all to authenticated
  using (public.shop_is_operational(shop_id))
  with check (public.shop_is_operational(shop_id));

drop policy if exists billing_gate_attendance on public.attendance;
create policy billing_gate_attendance
  on public.attendance as restrictive
  for all to authenticated
  using (public.shop_is_operational(shop_id))
  with check (public.shop_is_operational(shop_id));

drop policy if exists billing_gate_advances on public.advances;
create policy billing_gate_advances
  on public.advances as restrictive
  for all to authenticated
  using (public.shop_is_operational(shop_id))
  with check (public.shop_is_operational(shop_id));

drop policy if exists billing_gate_holidays on public.shop_holidays;
create policy billing_gate_holidays
  on public.shop_holidays as restrictive
  for all to authenticated
  using (public.shop_is_operational(shop_id))
  with check (public.shop_is_operational(shop_id));

drop policy if exists billing_gate_qr_codes on public.qr_codes;
create policy billing_gate_qr_codes
  on public.qr_codes as restrictive
  for all to authenticated
  using (public.shop_is_operational(shop_id))
  with check (public.shop_is_operational(shop_id));

drop policy if exists billing_gate_salary_payouts on public.salary_payouts;
create policy billing_gate_salary_payouts
  on public.salary_payouts as restrictive
  for all to authenticated
  using (public.shop_is_operational(shop_id))
  with check (public.shop_is_operational(shop_id));

drop policy if exists billing_gate_selfie_reads on storage.objects;
create policy billing_gate_selfie_reads
  on storage.objects as restrictive
  for select to authenticated
  using (
    bucket_id = 'selfies'
    and case
      when (storage.foldername(name))[1] ~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.shop_is_operational(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

create or replace function public.get_public_billing_offers()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'plans', jsonb_build_array(
      jsonb_build_object(
        'account_type', 'shop',
        'worker_band', config.shop_worker_band,
        'mrp_amount', config.shop_mrp_amount,
        'founding_amount', config.shop_founding_amount
      ),
      jsonb_build_object(
        'account_type', 'showroom',
        'worker_band', config.showroom_worker_band,
        'mrp_amount', config.showroom_mrp_amount,
        'founding_amount', config.showroom_founding_amount
      ),
      jsonb_build_object(
        'account_type', 'factory',
        'worker_band', config.factory_worker_band,
        'mrp_amount', config.factory_mrp_amount,
        'founding_amount', config.factory_founding_amount
      )
    ),
    'founding_slots_total', config.founding_slots_total,
    'founding_slots_claimed', config.founding_slots_claimed,
    'founding_slots_remaining', greatest(0, config.founding_slots_total - config.founding_slots_claimed),
    'payment_instructions', config.payment_instructions,
    'support_contact', config.support_contact
  )
  from public.billing_offer_config config
  where config.singleton;
$$;

revoke all on function public.get_public_billing_offers() from public;
grant execute on function public.get_public_billing_offers() to anon, authenticated;

create or replace function public.get_shop_billing_state(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  shop public.shops%rowtype;
  offers jsonb;
  v_now timestamptz := statement_timestamp();
  v_effective_status text := 'expired';
  v_expiry timestamptz;
  v_days_remaining integer;
  v_allowed boolean := false;
  v_admin boolean := false;
  v_remaining integer := 0;
  v_mrp numeric(12,2);
  v_founding_amount numeric(12,2);
  v_monthly_amount numeric(12,2);
  v_founding_eligible boolean := false;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'service_role') then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;

  select * into shop
  from public.shops
  where id = p_shop_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Workspace was not found.';
  end if;

  if auth.role() = 'authenticated' then
    v_admin := exists (
      select 1 from public.super_admins
      where user_id = auth.uid()
    );
    if v_admin then
      if not public.is_super_admin_aal2() then
        raise exception using errcode = '42501', message = 'Verified Super Admin access required.';
      end if;
    elsif shop.owner_id <> auth.uid() then
      raise exception using errcode = '42501', message = 'Workspace access denied.';
    end if;
  end if;

  offers := public.get_public_billing_offers();
  v_remaining := greatest(0, (offers ->> 'founding_slots_remaining')::integer);
  select (plan.value ->> 'mrp_amount')::numeric,
         (plan.value ->> 'founding_amount')::numeric
    into v_mrp, v_founding_amount
  from jsonb_array_elements(offers -> 'plans') as plan(value)
  where plan.value ->> 'account_type' = shop.account_type;
  v_founding_eligible := shop.is_founding_offer_eligible
    and v_remaining > 0
    and shop.plan_activated_at is null;
  v_monthly_amount := case
    when shop.is_founding_offer and shop.plan_activated_at is not null then shop.monthly_amount
    when v_founding_eligible then v_founding_amount
    else v_mrp
  end;

  if shop.billing_status = 'suspended' then
    v_effective_status := 'suspended';
  elsif shop.billing_status = 'pending_delete' then
    v_effective_status := 'pending_delete';
  elsif shop.billing_status = 'pending_verification' then
    if shop.plan_activated_at is not null
      and shop.current_period_end is not null
      and v_now <= shop.current_period_end then
      v_effective_status := 'active';
      v_expiry := shop.current_period_end;
    elsif shop.plan_activated_at is null
      and shop.trial_ends_at is not null
      and v_now <= shop.trial_ends_at then
      v_effective_status := 'trial';
      v_expiry := shop.trial_ends_at;
    else
      v_effective_status := 'pending_verification';
    end if;
  elsif shop.billing_status = 'trial'
    and shop.trial_ends_at is not null
    and v_now <= shop.trial_ends_at then
    v_effective_status := 'trial';
    v_expiry := shop.trial_ends_at;
  elsif shop.billing_status = 'active'
    and shop.current_period_end is not null
    and v_now <= shop.current_period_end then
    v_effective_status := 'active';
    v_expiry := shop.current_period_end;
  end if;

  v_allowed := v_effective_status in ('trial', 'active');
  if v_expiry is not null then
    v_days_remaining := greatest(0, ceil(extract(epoch from (v_expiry - v_now)) / 86400.0)::integer);
  end if;

  return jsonb_build_object(
    'organization_id', shop.id,
    'organization_name', shop.shop_name,
    'account_type', shop.account_type,
    'worker_band', shop.worker_band,
    'billing_status', shop.billing_status,
    'effective_status', v_effective_status,
    'reason', case
      when shop.billing_status = 'suspended' then coalesce(shop.suspended_reason, '')
      when shop.billing_status = 'pending_delete' then 'Permanent deletion is pending.'
      else ''
    end,
    'trial_starts_at', shop.trial_starts_at,
    'trial_ends_at', shop.trial_ends_at,
    'current_period_end', shop.current_period_end,
    'monthly_amount', v_monthly_amount,
    'mrp_amount', v_mrp,
    'plan_activated_at', shop.plan_activated_at,
    'is_founding_offer', shop.is_founding_offer,
    'is_founding_offer_eligible', v_founding_eligible,
    'founding_slots_remaining', v_remaining,
    'days_remaining', v_days_remaining,
    'expiring_soon', v_allowed and v_days_remaining is not null and v_days_remaining <= 3,
    'operational_allowed', v_allowed,
    'billing_only', v_effective_status in ('expired', 'pending_verification'),
    'show_offer_cards', shop.plan_activated_at is null
      and shop.billing_status not in ('suspended', 'pending_delete'),
    'payment_instructions', offers ->> 'payment_instructions',
    'support_contact', offers ->> 'support_contact',
    'offers', offers -> 'plans'
  );
end;
$$;

revoke all on function public.get_shop_billing_state(uuid) from public, anon;
grant execute on function public.get_shop_billing_state(uuid) to authenticated, service_role;

create or replace function public.get_my_billing_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  shop_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;
  select id into shop_id from public.shops where owner_id = auth.uid() order by created_at limit 1;
  if shop_id is null then
    raise exception using errcode = 'P0002', message = 'Workspace was not found.';
  end if;
  return public.get_shop_billing_state(shop_id);
end;
$$;

revoke all on function public.get_my_billing_state() from public, anon;
grant execute on function public.get_my_billing_state() to authenticated;

create or replace function public.submit_billing_payment(
  p_shop_id uuid,
  p_plan_tier text,
  p_utr_reference text,
  p_payment_date date,
  p_proof_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  shop public.shops%rowtype;
  config public.billing_offer_config%rowtype;
  v_reference text := upper(btrim(coalesce(p_utr_reference, '')));
  v_mrp numeric(12,2);
  v_quote numeric(12,2);
  v_is_founding boolean;
  v_payment_id uuid;
begin
  if actor_id is null then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;
  if v_reference !~ '^[A-Z0-9./-]{6,80}$' then
    raise exception using errcode = '22023', message = 'Enter a valid UTR/reference (6–80 letters or digits).';
  end if;
  if p_payment_date is null or p_payment_date > current_date then
    raise exception using errcode = '22023', message = 'Payment date cannot be in the future.';
  end if;
  if p_proof_url is not null and (
    p_proof_url !~* '^https://[^[:space:]]+$'
    or length(p_proof_url) > 2048
  ) then
    raise exception using errcode = '22023', message = 'Proof link must be a valid HTTPS URL.';
  end if;

  select * into shop
  from public.shops
  where id = p_shop_id and owner_id = actor_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Workspace access denied.';
  end if;
  if shop.billing_status in ('suspended', 'pending_delete') then
    raise exception using errcode = '42501', message = 'Payment submission is unavailable for this workspace.';
  end if;
  if p_plan_tier is distinct from shop.account_type then
    raise exception using errcode = '22023', message = 'Selected plan does not match the workspace account type.';
  end if;

  select * into config
  from public.billing_offer_config
  where singleton
  for share;

  v_mrp := case shop.account_type
    when 'showroom' then config.showroom_mrp_amount
    when 'factory' then config.factory_mrp_amount
    else config.shop_mrp_amount
  end;
  v_is_founding := shop.is_founding_offer
    or (
      shop.plan_activated_at is null
      and shop.is_founding_offer_eligible
      and config.founding_slots_claimed < config.founding_slots_total
    );
  v_quote := case
    when shop.is_founding_offer then shop.monthly_amount
    when v_is_founding then case shop.account_type
      when 'showroom' then config.showroom_founding_amount
      when 'factory' then config.factory_founding_amount
      else config.shop_founding_amount
    end
    else v_mrp
  end;

  insert into public.payment_submissions (
    organization_id, organization_name_snapshot, submitted_by, plan_tier,
    quoted_amount, mrp_amount, is_founding_rate, utr_reference, payment_date, proof_url
  ) values (
    shop.id, shop.shop_name, actor_id, shop.account_type,
    v_quote, v_mrp, v_is_founding,
    v_reference, p_payment_date, nullif(btrim(p_proof_url), '')
  )
  returning id into v_payment_id;

  update public.shops
  set billing_status = 'pending_verification',
      updated_at = now()
  where id = shop.id;

  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, actor_id, 'payment_submitted',
    jsonb_build_object(
      'payment_submission_id', v_payment_id,
      'plan_tier', shop.account_type,
      'quoted_amount', v_quote,
      'mrp_amount', v_mrp,
      'is_founding_rate', v_is_founding
    )
  );

  return v_payment_id;
end;
$$;

revoke all on function public.submit_billing_payment(uuid, text, text, date, text) from public, anon;
grant execute on function public.submit_billing_payment(uuid, text, text, date, text) to authenticated;

create or replace function public.list_super_admin_billing_organizations()
returns table (
  id uuid,
  shop_name text,
  account_type text,
  worker_band text,
  owner_id uuid,
  billing_status text,
  effective_status text,
  trial_starts_at timestamptz,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  monthly_amount numeric,
  mrp_amount numeric,
  suspended_reason text,
  suspended_at timestamptz,
  plan_activated_at timestamptz,
  is_founding_offer boolean,
  is_founding_offer_eligible boolean,
  deleted_requested_at timestamptz,
  worker_count bigint,
  days_remaining integer,
  expiring_soon boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_require_super_admin();
  return query
  select
    shop.id, shop.shop_name, shop.account_type, shop.worker_band, shop.owner_id,
    shop.billing_status, state.billing_state ->> 'effective_status',
    shop.trial_starts_at, shop.trial_ends_at, shop.current_period_end,
    shop.monthly_amount, shop.mrp_amount, shop.suspended_reason, shop.suspended_at,
    shop.plan_activated_at, shop.is_founding_offer,
    (state.billing_state ->> 'is_founding_offer_eligible')::boolean,
    shop.deleted_requested_at, count(worker.id),
    nullif(state.billing_state ->> 'days_remaining', '')::integer,
    (state.billing_state ->> 'expiring_soon')::boolean,
    shop.created_at
  from public.shops shop
  left join public.workers worker on worker.shop_id = shop.id
  cross join lateral (
    select public.get_shop_billing_state(shop.id) as billing_state
  ) state
  group by shop.id, state.billing_state
  order by shop.created_at desc;
end;
$$;

revoke all on function public.list_super_admin_billing_organizations() from public, anon;
grant execute on function public.list_super_admin_billing_organizations() to authenticated;

create or replace function public.list_super_admin_payment_queue()
returns table (
  id uuid,
  organization_id uuid,
  organization_name text,
  plan_tier text,
  quoted_amount numeric,
  mrp_amount numeric,
  is_founding_rate boolean,
  utr_reference text,
  payment_date date,
  proof_url text,
  submitted_by uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_require_super_admin();
  return query
  select payment.id, payment.organization_id,
    coalesce(shop.shop_name, payment.organization_name_snapshot),
    payment.plan_tier, payment.quoted_amount, payment.mrp_amount,
    payment.is_founding_rate, payment.utr_reference, payment.payment_date,
    payment.proof_url, payment.submitted_by, payment.created_at
  from public.payment_submissions payment
  left join public.shops shop on shop.id = payment.organization_id
  where payment.status = 'pending'
  order by payment.created_at asc;
end;
$$;

revoke all on function public.list_super_admin_payment_queue() from public, anon;
grant execute on function public.list_super_admin_payment_queue() to authenticated;

create or replace function public.list_super_admin_billing_audit(p_limit integer default 50)
returns table (
  id uuid,
  organization_id uuid,
  organization_name text,
  actor_user_id uuid,
  action text,
  metadata jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_require_super_admin();
  return query
  select entry.id, entry.organization_id, entry.organization_name_snapshot,
    entry.actor_user_id, entry.action, entry.metadata, entry.created_at
  from public.billing_audit_log entry
  order by entry.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

revoke all on function public.list_super_admin_billing_audit(integer) from public, anon;
grant execute on function public.list_super_admin_billing_audit(integer) to authenticated;

create or replace function public.list_super_admin_deletion_jobs()
returns table (
  organization_id uuid,
  organization_name text,
  status text,
  reason text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_require_super_admin();
  return query
  select job.organization_id, job.organization_name_snapshot, job.status,
    job.reason, job.created_at, job.updated_at
  from public.billing_deletion_jobs job
  where job.status <> 'completed'
  order by job.created_at desc;
end;
$$;

revoke all on function public.list_super_admin_deletion_jobs() from public, anon;
grant execute on function public.list_super_admin_deletion_jobs() to authenticated;

create or replace function public.review_billing_payment(
  p_payment_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  payment public.payment_submissions%rowtype;
  shop public.shops%rowtype;
  config public.billing_offer_config%rowtype;
  v_period_end timestamptz;
  v_status text;
begin
  perform public.billing_require_super_admin();
  if p_decision not in ('approve', 'reject') then
    raise exception using errcode = '22023', message = 'Invalid payment decision.';
  end if;
  if p_decision = 'reject'
    and length(btrim(coalesce(p_admin_note, ''))) < 3 then
    raise exception using errcode = '22023', message = 'A rejection reason is required.';
  end if;

  select * into payment
  from public.payment_submissions
  where id = p_payment_id
  for update;
  if not found or payment.status <> 'pending' then
    raise exception using errcode = 'P0002', message = 'Pending payment submission was not found.';
  end if;

  select * into shop
  from public.shops
  where id = payment.organization_id
  for update;
  if not found or shop.billing_status in ('suspended', 'pending_delete') then
    raise exception using errcode = '42501', message = 'Workspace must be reactivated before payment review.';
  end if;

  if p_decision = 'approve' then
    if payment.is_founding_rate and not shop.is_founding_offer then
      select * into config
      from public.billing_offer_config
      where singleton
      for update;
      if config.founding_slots_claimed >= config.founding_slots_total then
        raise exception using errcode = 'P0001', message = 'Founding offer slots are full; reject this submission with a note and ask the owner to resubmit at the current rate.';
      end if;
      update public.billing_offer_config
      set founding_slots_claimed = founding_slots_claimed + 1,
          updated_at = now()
      where singleton;
    end if;

    v_period_end := greatest(now(), coalesce(shop.current_period_end, now())) + interval '30 days';
    update public.shops
    set billing_status = 'active',
        plan_status = 'active',
        current_period_end = v_period_end,
        plan_activated_at = coalesce(plan_activated_at, now()),
        monthly_amount = payment.quoted_amount,
        mrp_amount = payment.mrp_amount,
        is_founding_offer = payment.is_founding_rate,
        is_founding_offer_eligible = false,
        suspended_reason = null,
        suspended_at = null,
        updated_at = now()
    where id = shop.id;

    update public.payment_submissions
    set status = 'approved',
        admin_note = nullif(btrim(p_admin_note), ''),
        reviewed_by = actor_id,
        reviewed_at = now()
    where id = payment.id;

    if (select founding_slots_claimed >= founding_slots_total
        from public.billing_offer_config where singleton) then
      update public.shops set is_founding_offer_eligible = false
      where plan_activated_at is null;
    end if;

    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      shop.id, shop.shop_name, actor_id, 'payment_approved',
      jsonb_build_object(
        'payment_submission_id', payment.id,
        'plan_tier', payment.plan_tier,
        'quoted_amount', payment.quoted_amount,
        'mrp_amount', payment.mrp_amount,
        'is_founding_rate', payment.is_founding_rate,
        'current_period_end', v_period_end
      )
    );
    v_status := 'active';
  else
    update public.payment_submissions
    set status = 'rejected',
        admin_note = left(btrim(p_admin_note), 1000),
        reviewed_by = actor_id,
        reviewed_at = now()
    where id = payment.id;

    v_status := case
      when shop.plan_activated_at is not null
        and shop.current_period_end is not null
        and now() <= shop.current_period_end then 'active'
      when shop.plan_activated_at is null
        and now() <= shop.trial_ends_at then 'trial'
      else 'expired'
    end;
    update public.shops
    set billing_status = v_status,
        plan_status = case when v_status = 'active' then 'active' else 'trial' end,
        updated_at = now()
    where id = shop.id;

    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      shop.id, shop.shop_name, actor_id, 'payment_rejected',
      jsonb_build_object(
        'payment_submission_id', payment.id,
        'quoted_amount', payment.quoted_amount,
        'is_founding_rate', payment.is_founding_rate,
        'reason', left(btrim(p_admin_note), 1000)
      )
    );
  end if;

  return jsonb_build_object('payment_id', payment.id, 'billing_status', v_status);
end;
$$;

revoke all on function public.review_billing_payment(uuid, text, text) from public, anon;
grant execute on function public.review_billing_payment(uuid, text, text) to authenticated;

create or replace function public.extend_shop_trial(
  p_shop_id uuid,
  p_days integer,
  p_reason text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  shop public.shops%rowtype;
  next_end timestamptz;
begin
  perform public.billing_require_super_admin();
  if p_days is null or p_days < 1 or p_days > 90 then
    raise exception using errcode = '22023', message = 'Trial extension must be between 1 and 90 days.';
  end if;
  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status in ('suspended', 'pending_delete') then
    raise exception using errcode = 'P0002', message = 'Workspace is not eligible for trial extension.';
  end if;
  next_end := greatest(now(), coalesce(shop.trial_ends_at, now())) + make_interval(days => p_days);
  update public.shops
  set trial_starts_at = coalesce(trial_starts_at, created_at),
      trial_ends_at = next_end,
      billing_status = case when plan_activated_at is null then 'trial' else billing_status end,
      plan_status = case when plan_activated_at is null then 'trial' else plan_status end,
      updated_at = now()
  where id = p_shop_id;
  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, actor_id, 'trial_extended',
    jsonb_build_object(
      'days_added', p_days,
      'old_trial_ends_at', shop.trial_ends_at,
      'new_trial_ends_at', next_end,
      'reason', nullif(left(btrim(coalesce(p_reason, '')), 500), '')
    )
  );
  return next_end;
end;
$$;

revoke all on function public.extend_shop_trial(uuid, integer, text) from public, anon;
grant execute on function public.extend_shop_trial(uuid, integer, text) to authenticated;

create or replace function public.suspend_shop(p_shop_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  shop public.shops%rowtype;
  reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  perform public.billing_require_super_admin();
  if length(reason) < 3 then
    raise exception using errcode = '22023', message = 'A suspension reason is required.';
  end if;
  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status = 'pending_delete' then
    raise exception using errcode = 'P0002', message = 'Workspace cannot be suspended.';
  end if;
  update public.shops
  set billing_status = 'suspended',
      plan_status = 'suspended',
      suspended_reason = reason,
      suspended_at = now(),
      updated_at = now()
  where id = p_shop_id;
  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, actor_id, 'workspace_suspended',
    jsonb_build_object('reason', reason, 'previous_billing_status', shop.billing_status)
  );
  return true;
end;
$$;

revoke all on function public.suspend_shop(uuid, text) from public, anon;
grant execute on function public.suspend_shop(uuid, text) to authenticated;

create or replace function public.reactivate_shop(
  p_shop_id uuid,
  p_reason text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  shop public.shops%rowtype;
  next_status text;
begin
  perform public.billing_require_super_admin();
  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status = 'pending_delete' then
    raise exception using errcode = 'P0002', message = 'Workspace cannot be reactivated.';
  end if;
  if shop.billing_status <> 'suspended' then
    raise exception using errcode = '22023', message = 'Workspace is not suspended.';
  end if;
  next_status := case
    when shop.plan_activated_at is not null
      and shop.current_period_end is not null
      and now() <= shop.current_period_end then 'active'
    when shop.plan_activated_at is null and now() <= shop.trial_ends_at then 'trial'
    else 'expired'
  end;
  update public.shops
  set billing_status = next_status,
      plan_status = case when next_status = 'active' then 'active' else 'trial' end,
      suspended_reason = null,
      suspended_at = null,
      updated_at = now()
  where id = p_shop_id;
  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, actor_id, 'workspace_reactivated',
    jsonb_build_object(
      'new_billing_status', next_status,
      'reason', nullif(left(btrim(coalesce(p_reason, '')), 500), '')
    )
  );
  return next_status;
end;
$$;

revoke all on function public.reactivate_shop(uuid, text) from public, anon;
grant execute on function public.reactivate_shop(uuid, text) to authenticated;

create or replace function public.begin_shop_permanent_deletion(
  p_shop_id uuid,
  p_exact_name text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  shop public.shops%rowtype;
  reason text := left(btrim(coalesce(p_reason, '')), 1000);
begin
  perform public.billing_require_super_admin();
  if length(reason) < 5 then
    raise exception using errcode = '22023', message = 'A deletion reason is required.';
  end if;
  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status = 'pending_delete' then
    raise exception using errcode = 'P0002', message = 'Workspace is not available for deletion.';
  end if;
  if shop.shop_name is distinct from p_exact_name then
    raise exception using errcode = '22023', message = 'The organization name did not match exactly.';
  end if;
  if shop.owner_id = actor_id or exists (
    select 1 from public.super_admins where user_id = shop.owner_id
  ) then
    raise exception using errcode = '42501', message = 'Super Admin accounts cannot be deleted through workspace cleanup.';
  end if;

  update public.shops
  set billing_status = 'pending_delete',
      plan_status = 'suspended',
      deleted_requested_at = now(),
      updated_at = now()
  where id = p_shop_id;
  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, actor_id, 'permanent_delete_requested',
    jsonb_build_object('reason', reason, 'requested_at', now())
  );
  return jsonb_build_object(
    'organization_id', shop.id,
    'organization_name', shop.shop_name,
    'requested_at', now(),
    'second_confirmation_required', true
  );
end;
$$;

revoke all on function public.begin_shop_permanent_deletion(uuid, text, text) from public, anon;
grant execute on function public.begin_shop_permanent_deletion(uuid, text, text) to authenticated;

create or replace function public.update_billing_offer_config(p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  config public.billing_offer_config%rowtype;
  new_limit integer;
begin
  perform public.billing_require_super_admin();
  if jsonb_typeof(p_config) <> 'object' then
    raise exception using errcode = '22023', message = 'Billing settings are invalid.';
  end if;
  select * into config from public.billing_offer_config where singleton for update;
  new_limit := coalesce(nullif(p_config ->> 'founding_slots_total', '')::integer, config.founding_slots_total);
  if new_limit < config.founding_slots_claimed or new_limit < 0 or new_limit > 10000 then
    raise exception using errcode = '22023', message = 'Founding slot limit cannot be below slots already claimed.';
  end if;

  update public.billing_offer_config
  set founding_slots_total = new_limit,
      shop_mrp_amount = coalesce(nullif(p_config ->> 'shop_mrp_amount', '')::numeric, shop_mrp_amount),
      shop_founding_amount = coalesce(nullif(p_config ->> 'shop_founding_amount', '')::numeric, shop_founding_amount),
      showroom_mrp_amount = coalesce(nullif(p_config ->> 'showroom_mrp_amount', '')::numeric, showroom_mrp_amount),
      showroom_founding_amount = coalesce(nullif(p_config ->> 'showroom_founding_amount', '')::numeric, showroom_founding_amount),
      factory_mrp_amount = coalesce(nullif(p_config ->> 'factory_mrp_amount', '')::numeric, factory_mrp_amount),
      factory_founding_amount = coalesce(nullif(p_config ->> 'factory_founding_amount', '')::numeric, factory_founding_amount),
      payment_instructions = left(coalesce(p_config ->> 'payment_instructions', payment_instructions), 2000),
      support_contact = left(coalesce(p_config ->> 'support_contact', support_contact), 200),
      updated_at = now()
  where singleton;

  if exists (
    select 1 from public.billing_offer_config
    where singleton and (
      shop_mrp_amount <= 0 or shop_founding_amount <= 0 or shop_founding_amount > shop_mrp_amount
      or showroom_mrp_amount <= 0 or showroom_founding_amount <= 0 or showroom_founding_amount > showroom_mrp_amount
      or factory_mrp_amount <= 0 or factory_founding_amount <= 0 or factory_founding_amount > factory_mrp_amount
    )
  ) then
    raise exception using errcode = '22023', message = 'Founding prices must be positive and no greater than their MRP.';
  end if;

  update public.shops shop
  set mrp_amount = case shop.account_type
        when 'showroom' then config.showroom_mrp_amount
        when 'factory' then config.factory_mrp_amount
        else config.shop_mrp_amount
      end,
      is_founding_offer_eligible = shop.plan_activated_at is null
        and shop.billing_status not in ('suspended', 'pending_delete')
        and config.founding_slots_claimed < config.founding_slots_total,
      monthly_amount = case
        when shop.is_founding_offer then shop.monthly_amount
        when shop.plan_activated_at is null
          and shop.billing_status not in ('suspended', 'pending_delete')
          and config.founding_slots_claimed < config.founding_slots_total
          then case shop.account_type
            when 'showroom' then config.showroom_founding_amount
            when 'factory' then config.factory_founding_amount
            else config.shop_founding_amount
          end
        else case shop.account_type
          when 'showroom' then config.showroom_mrp_amount
          when 'factory' then config.factory_mrp_amount
          else config.shop_mrp_amount
        end
      end
  from public.billing_offer_config config
  where config.singleton and shop.plan_activated_at is null;

  insert into public.billing_audit_log (actor_user_id, action, metadata)
  values (
    actor_id, 'billing_offer_config_updated',
    jsonb_build_object(
      'founding_slots_total', new_limit,
      'shop_mrp_amount', p_config -> 'shop_mrp_amount',
      'shop_founding_amount', p_config -> 'shop_founding_amount',
      'showroom_mrp_amount', p_config -> 'showroom_mrp_amount',
      'showroom_founding_amount', p_config -> 'showroom_founding_amount',
      'factory_mrp_amount', p_config -> 'factory_mrp_amount',
      'factory_founding_amount', p_config -> 'factory_founding_amount'
    )
  );
  return public.get_public_billing_offers();
end;
$$;

revoke all on function public.update_billing_offer_config(jsonb) from public, anon;
grant execute on function public.update_billing_offer_config(jsonb) to authenticated;

create or replace function public.claim_shop_deletion_job(p_shop_id uuid, p_exact_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  shop public.shops%rowtype;
  job public.billing_deletion_jobs%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'Service role required.';
  end if;

  select * into job from public.billing_deletion_jobs where organization_id = p_shop_id for update;
  if found then
    if job.organization_name_snapshot is distinct from p_exact_name then
      raise exception using errcode = '22023', message = 'Organization name mismatch.';
    end if;
    if job.status <> 'completed' then
      update public.billing_deletion_jobs
      set updated_at = now()
      where organization_id = p_shop_id;
    end if;
    return jsonb_build_object(
      'organization_id', job.organization_id,
      'organization_name', job.organization_name_snapshot,
      'owner_user_id', job.owner_user_id,
      'requested_by', job.requested_by,
      'reason', job.reason,
      'status', job.status
    );
  end if;

  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status <> 'pending_delete'
    or shop.shop_name is distinct from p_exact_name then
    raise exception using errcode = '42501', message = 'Confirmed deletion request was not found.';
  end if;

  insert into public.billing_deletion_jobs (
    organization_id, organization_name_snapshot, owner_user_id, requested_by, reason
  )
  select shop.id, shop.shop_name, shop.owner_id, actor_user_id,
    coalesce(metadata ->> 'reason', 'Reason unavailable.')
  from public.billing_audit_log
  where organization_id = shop.id and action = 'permanent_delete_requested'
  order by created_at desc
  limit 1
  returning * into job;

  if not found then
    raise exception using errcode = 'P0001', message = 'Deletion audit snapshot is missing.';
  end if;

  return jsonb_build_object(
    'organization_id', job.organization_id,
    'organization_name', job.organization_name_snapshot,
    'owner_user_id', job.owner_user_id,
    'requested_by', job.requested_by,
    'reason', job.reason,
    'status', job.status
  );
end;
$$;

revoke all on function public.claim_shop_deletion_job(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_shop_deletion_job(uuid, text) to service_role;

create or replace function public.cleanup_shop_billing_data(p_shop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  job public.billing_deletion_jobs%rowtype;
  shop public.shops%rowtype;
  owner_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'Service role required.';
  end if;
  select * into job from public.billing_deletion_jobs where organization_id = p_shop_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Deletion job was not found.';
  end if;
  if job.status in ('data_removed', 'auth_cleanup_failed', 'completed') then
    return jsonb_build_object(
      'organization_id', job.organization_id,
      'organization_name', job.organization_name_snapshot,
      'owner_user_id', job.owner_user_id,
      'status', job.status
    );
  end if;

  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status <> 'pending_delete' then
    raise exception using errcode = '42501', message = 'Workspace is not marked pending deletion.';
  end if;
  owner_id := shop.owner_id;

  delete from public.worker_sessions
  where worker_id in (select id from public.workers where shop_id = p_shop_id);
  delete from public.attendance where shop_id = p_shop_id;
  delete from public.advances where shop_id = p_shop_id;
  delete from public.shop_holidays where shop_id = p_shop_id;
  delete from public.qr_codes where shop_id = p_shop_id;
  delete from public.salary_payouts where shop_id = p_shop_id;
  delete from public.workers where shop_id = p_shop_id;
  delete from public.payment_submissions where organization_id = p_shop_id;
  delete from public.shops where id = p_shop_id;

  update public.billing_deletion_jobs
  set owner_user_id = owner_id,
      status = 'data_removed',
      updated_at = now()
  where organization_id = p_shop_id;

  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    p_shop_id, job.organization_name_snapshot, job.requested_by, 'permanent_delete_data_removed',
    jsonb_build_object('reason', job.reason, 'request_created_at', job.created_at)
  );

  return jsonb_build_object(
    'organization_id', p_shop_id,
    'organization_name', job.organization_name_snapshot,
    'owner_user_id', owner_id,
    'status', 'data_removed'
  );
end;
$$;

revoke all on function public.cleanup_shop_billing_data(uuid) from public, anon, authenticated;
grant execute on function public.cleanup_shop_billing_data(uuid) to service_role;

create or replace function public.finish_shop_deletion(
  p_shop_id uuid,
  p_auth_removed boolean,
  p_auth_retained boolean,
  p_failure_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  job public.billing_deletion_jobs%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'Service role required.';
  end if;
  select * into job from public.billing_deletion_jobs where organization_id = p_shop_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Deletion job was not found.';
  end if;

  if p_auth_removed or p_auth_retained then
    update public.billing_deletion_jobs
    set owner_user_id = null, status = 'completed', updated_at = now()
    where organization_id = p_shop_id;
    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      p_shop_id, job.organization_name_snapshot, job.requested_by, 'permanent_delete_completed',
      jsonb_build_object(
        'reason', job.reason,
        'owner_auth_removed', p_auth_removed,
        'owner_auth_retained_shared', p_auth_retained
      )
    );
  else
    update public.billing_deletion_jobs
    set status = 'auth_cleanup_failed', updated_at = now()
    where organization_id = p_shop_id;
    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      p_shop_id, job.organization_name_snapshot, job.requested_by, 'permanent_delete_auth_cleanup_failed',
      jsonb_build_object('error_code', left(coalesce(p_failure_code, 'unknown'), 64))
    );
  end if;
  return true;
end;
$$;

revoke all on function public.finish_shop_deletion(uuid, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.finish_shop_deletion(uuid, boolean, boolean, text) to service_role;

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
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_require_super_admin();
  return query
  select shop.id, shop.shop_name, shop.business_type, shop.owner_id,
    shop.billing_status, shop.trial_ends_at, count(worker.id), shop.created_at
  from public.shops shop
  left join public.workers worker on worker.shop_id = shop.id
  group by shop.id
  order by shop.created_at desc;
end;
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
  raise exception using errcode = '42501', message = 'Use the billing lifecycle controls.';
end;
$$;

revoke all on function public.set_super_admin_shop_status(uuid, text, timestamptz)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
