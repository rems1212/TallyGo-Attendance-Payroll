begin;

alter table public.shops
  add column if not exists billing_cohort text not null default 'standard',
  add column if not exists plan_locked_at timestamptz,
  add column if not exists expired_at timestamptz;

with ranked_shops as (
  select shop.id,
    row_number() over (
      order by shop.is_founding_offer desc, shop.created_at, shop.id
    ) as founding_rank
  from public.shops shop
)
update public.shops shop
set billing_cohort = case when ranked.founding_rank <= 10 then 'founding' else 'standard' end,
    plan_locked_at = coalesce(shop.plan_locked_at, shop.created_at, now())
from ranked_shops ranked
where ranked.id = shop.id;

alter table public.shops
  alter column plan_locked_at set default now(),
  alter column plan_locked_at set not null,
  drop constraint if exists shops_billing_cohort_check,
  add constraint shops_billing_cohort_check
    check (billing_cohort in ('founding', 'standard'));

alter table public.shops
  drop constraint if exists shops_plan_status_check,
  add constraint shops_plan_status_check
    check (plan_status in ('trial', 'active', 'suspended', 'expired'));

update public.billing_offer_config
set founding_slots_total = 10,
    founding_slots_claimed = least(10, (
      select count(*)::integer
      from public.shops
      where billing_cohort = 'founding'
    )),
    updated_at = now()
where singleton;

update public.shops shop
set is_founding_offer_eligible = shop.billing_cohort = 'founding'
    and shop.plan_activated_at is null
    and shop.billing_status not in ('suspended', 'pending_delete');

update public.shops
set billing_status = 'expired',
    plan_status = 'expired',
    expired_at = coalesce(expired_at, case when plan_activated_at is null then trial_ends_at else current_period_end end),
    suspended_reason = coalesce(suspended_reason, 'Subscription period expired. Renew the locked plan to restore owner access.'),
    updated_at = now()
where (billing_status = 'trial' and plan_activated_at is null and trial_ends_at <= now())
   or (billing_status = 'active' and current_period_end is not null and current_period_end <= now());

alter table public.payment_submissions
  add column if not exists term_amount numeric(12,2) not null default 0,
  add column if not exists catchup_amount numeric(12,2) not null default 0,
  add column if not exists overdue_days integer not null default 0,
  add column if not exists valid_until_preview timestamptz;

update public.payment_submissions
set term_amount = quoted_amount,
    catchup_amount = 0,
    overdue_days = 0
where term_amount = 0;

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
  select * into config
  from public.billing_offer_config
  where singleton
  for update;

  if tg_op = 'UPDATE' and new.business_type is distinct from old.business_type then
    if not public.is_super_admin_aal2() then
      raise exception using errcode = '42501', message = 'Plan changes require verified Super Admin approval.';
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
    new.monthly_amount := case next_type
      when 'showroom' then case when new.billing_cohort = 'founding' then config.showroom_founding_amount else config.showroom_mrp_amount end
      when 'factory' then case when new.billing_cohort = 'founding' then config.factory_founding_amount else config.factory_mrp_amount end
      else case when new.billing_cohort = 'founding' then config.shop_founding_amount else config.shop_mrp_amount end
    end;
    new.is_founding_offer_eligible := new.billing_cohort = 'founding'
      and new.plan_activated_at is null;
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
    if config.founding_slots_claimed < 10 then
      new.billing_cohort := 'founding';
      new.is_founding_offer_eligible := true;
      new.monthly_amount := case next_type
        when 'showroom' then config.showroom_founding_amount
        when 'factory' then config.factory_founding_amount
        else config.shop_founding_amount
      end;
      update public.billing_offer_config
      set founding_slots_total = 10,
          founding_slots_claimed = founding_slots_claimed + 1,
          updated_at = now()
      where singleton and founding_slots_claimed < 10;
      if not found then
        new.billing_cohort := 'standard';
        new.is_founding_offer_eligible := false;
        new.monthly_amount := new.mrp_amount;
      end if;
    else
      new.billing_cohort := 'standard';
      new.is_founding_offer_eligible := false;
      new.monthly_amount := new.mrp_amount;
    end if;
    new.plan_locked_at := coalesce(new.plan_locked_at, now());
    new.trial_starts_at := coalesce(new.trial_starts_at, new.created_at, now());
    new.trial_ends_at := coalesce(new.trial_ends_at, new.trial_starts_at + interval '10 days');
    new.billing_status := coalesce(new.billing_status, 'trial');
  end if;
  return new;
end;
$$;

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
    new.billing_status, new.suspended_reason, new.suspended_at, new.deleted_requested_at,
    new.billing_cohort, new.plan_locked_at, new.expired_at
  ) is distinct from row(
    old.account_type, old.worker_band, old.mrp_amount, old.monthly_amount,
    old.is_founding_offer, old.is_founding_offer_eligible, old.plan_activated_at,
    old.trial_starts_at, old.trial_ends_at, old.current_period_end,
    old.billing_status, old.suspended_reason, old.suspended_at, old.deleted_requested_at,
    old.billing_cohort, old.plan_locked_at, old.expired_at
  ) then
    raise exception using errcode = '42501', message = 'Billing fields can only be changed through approved billing controls.';
  end if;
  return new;
end;
$$;

create or replace function public.change_shop_plan_tier(
  p_shop_id uuid,
  p_plan_tier text,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  shop public.shops%rowtype;
begin
  perform public.billing_require_super_admin();
  if p_plan_tier not in ('shop', 'showroom', 'factory')
    or length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception using errcode = '22023', message = 'Select a valid plan and provide a reason of at least five characters.';
  end if;
  select * into shop from public.shops where id = p_shop_id for update;
  if not found or shop.billing_status = 'pending_delete' then
    raise exception using errcode = 'P0002', message = 'Workspace cannot be changed.';
  end if;
  update public.shops
  set business_type = p_plan_tier,
      updated_at = now()
  where id = shop.id;
  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, auth.uid(), 'workspace_plan_changed',
    jsonb_build_object(
      'old_plan_tier', shop.account_type,
      'new_plan_tier', p_plan_tier,
      'reason', left(btrim(p_reason), 1000)
    )
  );
  return true;
end;
$$;

revoke all on function public.change_shop_plan_tier(uuid, text, text) from public, anon;
grant execute on function public.change_shop_plan_tier(uuid, text, text) to authenticated;

create or replace function public.get_public_billing_offers()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with plan_catalog as (
    select plan.plan_tier, plan.worker_band
    from public.billing_offer_config config
    cross join lateral (values
      ('shop'::text, config.shop_worker_band),
      ('showroom'::text, config.showroom_worker_band),
      ('factory'::text, config.factory_worker_band)
    ) as plan(plan_tier, worker_band)
    where config.singleton
  )
  select jsonb_build_object(
    'plans', (
      select jsonb_agg(jsonb_build_object(
        'account_type', catalog.plan_tier,
        'worker_band', catalog.worker_band,
        'mrp_amount', standard_price.quoted_amount,
        'founding_amount', founding_price.quoted_amount,
        'term_prices', (
          select jsonb_agg(jsonb_build_object(
            'cohort_type', price.cohort_type,
            'billing_term_months', price.billing_term_months,
            'base_amount', price.base_amount,
            'quoted_amount', price.quoted_amount,
            'discount_amount', price.discount_amount
          ) order by price.cohort_type, price.billing_term_months)
          from public.billing_plan_prices price
          where price.plan_tier = catalog.plan_tier
        )
      ) order by catalog.plan_tier)
      from plan_catalog catalog
      left join public.billing_plan_prices standard_price
        on standard_price.plan_tier = catalog.plan_tier
        and standard_price.cohort_type = 'standard'
        and standard_price.billing_term_months = 1
      left join public.billing_plan_prices founding_price
        on founding_price.plan_tier = catalog.plan_tier
        and founding_price.cohort_type = 'founding'
        and founding_price.billing_term_months = 1
    ),
    'founding_slots_total', 10,
    'founding_slots_claimed', least(10, config.founding_slots_claimed),
    'founding_slots_remaining', greatest(0, 10 - least(10, config.founding_slots_claimed)),
    'founding_slots_by_plan', jsonb_build_object(
      'shop', (select count(*) from public.shops where billing_cohort = 'founding' and account_type = 'shop'),
      'showroom', (select count(*) from public.shops where billing_cohort = 'founding' and account_type = 'showroom'),
      'factory', (select count(*) from public.shops where billing_cohort = 'founding' and account_type = 'factory')
    ),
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
  v_expired_at timestamptz;
  v_days_remaining integer;
  v_overdue_days integer := 0;
  v_overdue_months integer := 0;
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
  select * into shop from public.shops where id = p_shop_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Workspace was not found.';
  end if;

  if auth.role() = 'authenticated' then
    v_admin := exists (select 1 from public.super_admins where user_id = auth.uid());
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
  v_founding_eligible := shop.billing_cohort = 'founding'
    and shop.plan_activated_at is null
    and shop.billing_status not in ('suspended', 'pending_delete');
  v_monthly_amount := case
    when shop.plan_activated_at is not null then shop.monthly_amount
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
  else
    v_effective_status := 'expired';
  end if;

  v_expired_at := coalesce(
    shop.expired_at,
    case
      when shop.plan_activated_at is null and shop.trial_ends_at < v_now then shop.trial_ends_at
      when shop.plan_activated_at is not null and shop.current_period_end < v_now then shop.current_period_end
      else null
    end
  );
  if v_expired_at is not null then
    v_overdue_days := greatest(
      0,
      (v_now at time zone 'Asia/Kolkata')::date
        - (v_expired_at at time zone 'Asia/Kolkata')::date
    );
    v_overdue_months := v_overdue_days / 30;
  end if;
  v_allowed := v_effective_status in ('trial', 'active');
  if v_expiry is not null then
    v_days_remaining := greatest(0, ceil(extract(epoch from (v_expiry - v_now)) / 86400.0)::integer);
  end if;

  return jsonb_build_object(
    'organization_id', shop.id,
    'organization_name', shop.shop_name,
    'account_type', shop.account_type,
    'plan_locked_at', shop.plan_locked_at,
    'plan_locked', true,
    'billing_cohort', shop.billing_cohort,
    'worker_band', shop.worker_band,
    'billing_status', shop.billing_status,
    'effective_status', v_effective_status,
    'reason', case
      when shop.billing_status = 'suspended' then coalesce(shop.suspended_reason, 'Workspace access is suspended by an administrator.')
      when shop.billing_status = 'pending_delete' then 'Permanent deletion is pending.'
      when v_effective_status = 'expired' then 'The trial or paid subscription period has expired. Renew to restore owner access.'
      else ''
    end,
    'trial_starts_at', shop.trial_starts_at,
    'trial_ends_at', shop.trial_ends_at,
    'current_period_end', shop.current_period_end,
    'expired_at', v_expired_at,
    'overdue_days', v_overdue_days,
    'overdue_months', v_overdue_months,
    'monthly_amount', v_monthly_amount,
    'mrp_amount', v_mrp,
    'plan_activated_at', shop.plan_activated_at,
    'is_founding_offer', shop.billing_cohort = 'founding',
    'is_founding_offer_eligible', v_founding_eligible,
    'founding_slots_remaining', v_remaining,
    'days_remaining', v_days_remaining,
    'expiring_soon', v_allowed and v_days_remaining is not null and v_days_remaining <= 3,
    'operational_allowed', v_allowed,
    'attendance_allowed', shop.billing_status not in ('suspended', 'pending_delete'),
    'billing_only', v_effective_status in ('expired', 'pending_verification'),
    'show_offer_cards', false,
    'payment_instructions', offers ->> 'payment_instructions',
    'support_contact', offers ->> 'support_contact',
    'offers', offers -> 'plans'
  );
end;
$$;

revoke all on function public.get_shop_billing_state(uuid) from public, anon;
grant execute on function public.get_shop_billing_state(uuid) to authenticated, service_role;

create or replace function public.get_shop_renewal_quote(
  p_shop_id uuid,
  p_billing_term_months smallint
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  shop public.shops%rowtype;
  v_price public.billing_plan_prices%rowtype;
  v_monthly_price numeric(12,2);
  v_expired_at timestamptz;
  v_overdue_days integer := 0;
  v_overdue_months integer := 0;
  v_catchup_amount numeric(12,2) := 0;
  v_effective_start timestamptz;
  v_valid_until timestamptz;
begin
  if actor_id is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;
  select * into shop from public.shops where id = p_shop_id;
  if not found or shop.owner_id <> actor_id then
    raise exception using errcode = '42501', message = 'Workspace access denied.';
  end if;
  if shop.billing_status in ('suspended', 'pending_delete') then
    raise exception using errcode = '42501', message = 'Renewal is unavailable for this workspace. Contact support.';
  end if;
  if p_billing_term_months not in (1, 6, 12) then
    raise exception using errcode = '22023', message = 'Select a valid 1, 6, or 12-month renewal term.';
  end if;

  select * into v_price
  from public.billing_plan_prices
  where cohort_type = shop.billing_cohort
    and plan_tier = shop.account_type
    and billing_term_months = p_billing_term_months;
  if not found then
    raise exception using errcode = 'P0001', message = 'The locked plan price is unavailable.';
  end if;
  select quoted_amount into v_monthly_price
  from public.billing_plan_prices
  where cohort_type = shop.billing_cohort
    and plan_tier = shop.account_type
    and billing_term_months = 1;
  if v_monthly_price is null then
    raise exception using errcode = 'P0001', message = 'The locked plan monthly price is unavailable.';
  end if;

  v_expired_at := coalesce(
    shop.expired_at,
    case
      when shop.plan_activated_at is null
        and shop.trial_ends_at < statement_timestamp() then shop.trial_ends_at
      when shop.plan_activated_at is not null
        and shop.current_period_end < statement_timestamp() then shop.current_period_end
      else null
    end
  );
  if v_expired_at is not null then
    v_overdue_days := greatest(
      0,
      (statement_timestamp() at time zone 'Asia/Kolkata')::date
        - (v_expired_at at time zone 'Asia/Kolkata')::date
    );
    v_overdue_months := v_overdue_days / 30;
    v_catchup_amount := round((v_monthly_price / 30) * v_overdue_days, 0);
  end if;

  v_effective_start := case
    when v_expired_at is not null then statement_timestamp()
    else greatest(statement_timestamp(), coalesce(shop.current_period_end, statement_timestamp()))
  end;
  v_valid_until := v_effective_start + make_interval(months => p_billing_term_months::integer);

  return jsonb_build_object(
    'organization_id', shop.id,
    'plan_tier', shop.account_type,
    'cohort_type', shop.billing_cohort,
    'billing_term_months', p_billing_term_months,
    'expired_at', v_expired_at,
    'overdue_days', v_overdue_days,
    'overdue_months', v_overdue_months,
    'monthly_price', v_monthly_price,
    'catchup_amount', v_catchup_amount,
    'term_amount', v_price.quoted_amount,
    'discount_amount', v_price.discount_amount,
    'combined_total', v_price.quoted_amount + v_catchup_amount,
    'effective_start_at', v_effective_start,
    'valid_until', v_valid_until
  );
end;
$$;

revoke all on function public.get_shop_renewal_quote(uuid, smallint) from public, anon;
grant execute on function public.get_shop_renewal_quote(uuid, smallint) to authenticated;

create or replace function public.submit_billing_payment(
  p_shop_id uuid,
  p_plan_tier text,
  p_billing_term_months smallint,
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
  price public.billing_plan_prices%rowtype;
  quote jsonb;
  v_reference text;
  v_payment_id uuid;
begin
  if actor_id is null then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;
  if p_plan_tier not in ('shop', 'showroom', 'factory')
    or p_billing_term_months not in (1, 6, 12) then
    raise exception using errcode = '22023', message = 'Invalid plan or billing period.';
  end if;
  v_reference := upper(regexp_replace(btrim(coalesce(p_utr_reference, '')), '[^A-Za-z0-9]', '', 'g'));
  if length(v_reference) < 6 or length(v_reference) > 80 then
    raise exception using errcode = '22023', message = 'Enter a valid UTR or transaction reference.';
  end if;
  if p_payment_date is null or p_payment_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception using errcode = '22023', message = 'Payment date is invalid.';
  end if;
  if p_proof_url is not null and (
    btrim(p_proof_url) = ''
    or p_proof_url !~* '^https://[^[:space:]]+$'
    or length(p_proof_url) > 2048
  ) then
    raise exception using errcode = '22023', message = 'Proof link must be a valid HTTPS URL.';
  end if;
  if exists (select 1 from public.payment_submissions where lower(utr_reference) = lower(v_reference)) then
    raise exception using errcode = '23505', message = 'This UTR reference has already been submitted.';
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
    raise exception using errcode = '22023', message = 'The registered plan is locked. Plan changes require Super Admin approval.';
  end if;
  if exists (
    select 1 from public.payment_submissions
    where organization_id = shop.id and status = 'pending'
  ) then
    raise exception using errcode = 'P0001', message = 'A payment submission is already pending approval.';
  end if;

  quote := public.get_shop_renewal_quote(shop.id, p_billing_term_months);
  select * into price
  from public.billing_plan_prices
  where cohort_type = shop.billing_cohort
    and plan_tier = shop.account_type
    and billing_term_months = p_billing_term_months;
  if not found then
    raise exception using errcode = 'P0001', message = 'The locked plan price is unavailable.';
  end if;

  insert into public.payment_submissions (
    organization_id, organization_name_snapshot, submitted_by, plan_tier,
    quoted_amount, mrp_amount, is_founding_rate, billing_term_months,
    cohort_type, discount_amount, utr_reference, payment_date, proof_url,
    term_amount, catchup_amount, overdue_days, valid_until_preview
  ) values (
    shop.id, shop.shop_name, actor_id, shop.account_type,
    (quote ->> 'combined_total')::numeric, price.base_amount,
    shop.billing_cohort = 'founding', p_billing_term_months,
    shop.billing_cohort, price.discount_amount, v_reference,
    p_payment_date, nullif(btrim(p_proof_url), ''),
    (quote ->> 'term_amount')::numeric,
    (quote ->> 'catchup_amount')::numeric,
    (quote ->> 'overdue_days')::integer,
    (quote ->> 'valid_until')::timestamptz
  )
  returning id into v_payment_id;

  update public.shops
  set billing_status = 'pending_verification',
      expired_at = coalesce(expired_at, (quote ->> 'expired_at')::timestamptz),
      updated_at = now()
  where id = shop.id;

  insert into public.billing_audit_log (
    organization_id, organization_name_snapshot, actor_user_id, action, metadata
  ) values (
    shop.id, shop.shop_name, actor_id, 'payment_submitted',
    jsonb_build_object(
      'payment_submission_id', v_payment_id,
      'plan_tier', shop.account_type,
      'billing_term_months', p_billing_term_months,
      'cohort_type', shop.billing_cohort,
      'quoted_amount', (quote ->> 'combined_total')::numeric,
      'term_amount', (quote ->> 'term_amount')::numeric,
      'catchup_amount', (quote ->> 'catchup_amount')::numeric,
      'overdue_days', (quote ->> 'overdue_days')::integer,
      'valid_until_preview', (quote ->> 'valid_until')::timestamptz
    )
  );
  return v_payment_id;
end;
$$;

revoke all on function public.submit_billing_payment(uuid, text, smallint, text, date, text) from public, anon;
grant execute on function public.submit_billing_payment(uuid, text, smallint, text, date, text) to authenticated;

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
  price public.billing_plan_prices%rowtype;
  standard_price public.billing_plan_prices%rowtype;
  v_period_end timestamptz;
  v_effective_start timestamptz;
  v_status text;
begin
  perform public.billing_require_super_admin();
  if p_decision not in ('approve', 'reject') then
    raise exception using errcode = '22023', message = 'Invalid payment decision.';
  end if;
  if p_decision = 'reject' and length(btrim(coalesce(p_admin_note, ''))) < 3 then
    raise exception using errcode = '22023', message = 'A rejection reason is required.';
  end if;

  select * into payment from public.payment_submissions where id = p_payment_id for update;
  if not found or payment.status <> 'pending' then
    raise exception using errcode = 'P0002', message = 'Pending payment submission was not found.';
  end if;
  select * into shop from public.shops where id = payment.organization_id for update;
  if not found or shop.billing_status in ('suspended', 'pending_delete') then
    raise exception using errcode = '42501', message = 'Workspace must be reactivated before payment review.';
  end if;
  if payment.plan_tier is distinct from shop.account_type
    or payment.cohort_type is distinct from shop.billing_cohort then
    raise exception using errcode = '22023', message = 'Payment plan or cohort no longer matches the locked workspace.';
  end if;

  if p_decision = 'approve' then
    select * into price
    from public.billing_plan_prices
    where cohort_type = shop.billing_cohort
      and plan_tier = shop.account_type
      and billing_term_months = payment.billing_term_months;
    if not found
      or payment.term_amount is distinct from price.quoted_amount
      or payment.discount_amount is distinct from price.discount_amount
      or payment.quoted_amount is distinct from payment.term_amount + payment.catchup_amount
      or payment.catchup_amount is distinct from round((
        select monthly.quoted_amount / 30 * payment.overdue_days
        from public.billing_plan_prices monthly
        where monthly.cohort_type = shop.billing_cohort
          and monthly.plan_tier = shop.account_type
          and monthly.billing_term_months = 1
      ), 0) then
      raise exception using errcode = '22023', message = 'Submitted amount does not match server-verified plan and catch-up pricing.';
    end if;
    select * into standard_price
    from public.billing_plan_prices
    where cohort_type = 'standard'
      and plan_tier = shop.account_type
      and billing_term_months = payment.billing_term_months;
    if payment.mrp_amount is distinct from standard_price.base_amount then
      raise exception using errcode = '22023', message = 'Submitted list price does not match the server pricing table.';
    end if;

    v_effective_start := greatest(clock_timestamp(), coalesce(shop.current_period_end, clock_timestamp()));
    v_period_end := v_effective_start + make_interval(months => payment.billing_term_months::integer);
    update public.shops
    set billing_status = 'active',
        plan_status = 'active',
        current_period_end = v_period_end,
        plan_activated_at = coalesce(plan_activated_at, now()),
        monthly_amount = payment.term_amount / payment.billing_term_months,
        mrp_amount = standard_price.base_amount,
        is_founding_offer = shop.billing_cohort = 'founding',
        is_founding_offer_eligible = false,
        expired_at = null,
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

    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      shop.id, shop.shop_name, actor_id, 'payment_approved',
      jsonb_build_object(
        'payment_submission_id', payment.id,
        'plan_tier', payment.plan_tier,
        'billing_term_months', payment.billing_term_months,
        'cohort_type', payment.cohort_type,
        'quoted_amount', payment.quoted_amount,
        'term_amount', payment.term_amount,
        'catchup_amount', payment.catchup_amount,
        'overdue_days', payment.overdue_days,
        'discount_amount', payment.discount_amount,
        'effective_start_at', v_effective_start,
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
      when shop.plan_activated_at is null and now() <= shop.trial_ends_at then 'trial'
      else 'expired'
    end;
    update public.shops
    set billing_status = v_status,
        plan_status = v_status,
        expired_at = case
          when v_status = 'expired' then coalesce(
            expired_at,
            case when plan_activated_at is null then trial_ends_at else current_period_end end
          )
          else null
        end,
        updated_at = now()
    where id = shop.id;
    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      shop.id, shop.shop_name, actor_id, 'payment_rejected',
      jsonb_build_object(
        'payment_submission_id', payment.id,
        'quoted_amount', payment.quoted_amount,
        'cohort_type', payment.cohort_type,
        'billing_term_months', payment.billing_term_months,
        'reason', left(btrim(p_admin_note), 1000)
      )
    );
  end if;

  return jsonb_build_object(
    'payment_id', payment.id,
    'billing_status', v_status,
    'billing_term_months', payment.billing_term_months,
    'current_period_end', v_period_end
  );
end;
$$;

revoke all on function public.review_billing_payment(uuid, text, text) from public, anon;
grant execute on function public.review_billing_payment(uuid, text, text) to authenticated;

create or replace function public.expire_due_billing_subscriptions()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  shop public.shops%rowtype;
  expired_count integer := 0;
  deadline timestamptz;
begin
  for shop in
    select *
    from public.shops
    where (
      billing_status = 'trial'
      and plan_activated_at is null
      and trial_ends_at <= statement_timestamp()
    ) or (
      billing_status = 'active'
      and current_period_end is not null
      and current_period_end <= statement_timestamp()
    )
    for update skip locked
  loop
    deadline := case
      when shop.plan_activated_at is null then shop.trial_ends_at
      else shop.current_period_end
    end;
    update public.shops
    set billing_status = 'expired',
        plan_status = 'expired',
        expired_at = coalesce(expired_at, deadline),
        suspended_reason = 'Subscription period expired. Renew the locked plan to restore owner access.',
        updated_at = now()
    where id = shop.id
      and billing_status in ('trial', 'active');
    if found then
      expired_count := expired_count + 1;
      insert into public.billing_audit_log (
        organization_id, organization_name_snapshot, action, metadata
      ) values (
        shop.id, shop.shop_name, 'subscription_expired',
        jsonb_build_object(
          'expired_at', coalesce(shop.expired_at, deadline),
          'previous_billing_status', shop.billing_status,
          'plan_tier', shop.account_type
        )
      );
    end if;
  end loop;
  return expired_count;
end;
$$;

revoke all on function public.expire_due_billing_subscriptions() from public, anon, authenticated;
grant execute on function public.expire_due_billing_subscriptions() to service_role;

do $$
declare
  job_id bigint;
begin
  for job_id in select jobid from cron.job where jobname = 'tallygo_expire_billing_subscriptions'
  loop
    perform cron.unschedule(job_id);
  end loop;
  perform cron.schedule(
    'tallygo_expire_billing_subscriptions',
    '*/5 * * * *',
    'select public.expire_due_billing_subscriptions();'
  );
end;
$$;

commit;
