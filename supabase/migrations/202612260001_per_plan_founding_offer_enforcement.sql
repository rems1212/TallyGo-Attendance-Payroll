begin;

create table if not exists public.founding_offer_plan_slots (
  plan_tier text primary key check (plan_tier in ('shop', 'showroom', 'factory')),
  claimed_count integer not null default 0 check (claimed_count between 0 and 10),
  updated_at timestamptz not null default now()
);

create table if not exists public.founding_offer_claims (
  organization_id uuid not null,
  plan_tier text not null check (plan_tier in ('shop', 'showroom', 'factory')),
  claimed_at timestamptz not null default now(),
  primary key (organization_id, plan_tier)
);

comment on table public.founding_offer_claims is
  'Per-plan Founding allocation ledger. Claims remain after organization deletion or an authorized plan change so consumed slots are not reused.';

alter table public.founding_offer_plan_slots enable row level security;
alter table public.founding_offer_claims enable row level security;
revoke all on table public.founding_offer_plan_slots from public, anon, authenticated;
revoke all on table public.founding_offer_claims from public, anon, authenticated;

insert into public.founding_offer_plan_slots (plan_tier)
values ('shop'), ('showroom'), ('factory')
on conflict (plan_tier) do nothing;

do $$
begin
  if exists (
    select 1
    from public.shops
    where billing_cohort = 'founding'
      and account_type in ('shop', 'showroom', 'factory')
    group by account_type
    having count(*) > 10
  ) then
    raise exception 'Cannot backfill per-plan Founding allocations: an existing plan already exceeds 10 Founding organizations.';
  end if;
end;
$$;

insert into public.founding_offer_claims (organization_id, plan_tier, claimed_at)
select shop.id, shop.account_type, coalesce(shop.plan_locked_at, shop.created_at, now())
from public.shops shop
where shop.billing_cohort = 'founding'
  and shop.account_type in ('shop', 'showroom', 'factory')
on conflict (organization_id, plan_tier) do nothing;

update public.founding_offer_plan_slots slots
set claimed_count = (
      select count(*)::integer
      from public.founding_offer_claims claim
      where claim.plan_tier = slots.plan_tier
    ),
    updated_at = now();

update public.billing_offer_config
set founding_slots_total = 10,
    founding_slots_claimed = least(10, (
      select count(*)::integer
      from public.founding_offer_claims
    )),
    updated_at = now()
where singleton;

create or replace function public.initialize_shop_billing_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  config public.billing_offer_config%rowtype;
  next_type text;
  claimed integer;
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

    if old.billing_cohort = 'founding' and next_type is distinct from old.account_type then
      perform 1
      from public.founding_offer_plan_slots slots
      where slots.plan_tier in (old.account_type, next_type)
      order by slots.plan_tier
      for update;

      if not exists (
        select 1
        from public.founding_offer_claims claim
        where claim.organization_id = old.id
          and claim.plan_tier = old.account_type
      ) then
        raise exception using errcode = 'P0001', message = 'The workspace does not have a Founding allocation for its locked plan.';
      end if;

      select slots.claimed_count into claimed
      from public.founding_offer_plan_slots slots
      where slots.plan_tier = next_type;

      if not exists (
        select 1
        from public.founding_offer_claims claim
        where claim.organization_id = old.id
          and claim.plan_tier = next_type
      ) then
        if claimed >= 10 then
          raise exception using errcode = 'P0001', message = 'The Founding allocation for the selected plan is full.';
        end if;

        update public.founding_offer_plan_slots
        set claimed_count = claimed_count + 1,
            updated_at = now()
        where plan_tier = next_type
          and claimed_count < 10;
        if not found then
          raise exception using errcode = 'P0001', message = 'The Founding allocation for the selected plan is full.';
        end if;

        insert into public.founding_offer_claims (organization_id, plan_tier)
        values (old.id, next_type);
      end if;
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

    select slots.claimed_count into claimed
    from public.founding_offer_plan_slots slots
    where slots.plan_tier = next_type
    for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'Founding allocation is unavailable for the selected plan.';
    end if;

    if claimed < 10 then
      update public.founding_offer_plan_slots
      set claimed_count = claimed_count + 1,
          updated_at = now()
      where plan_tier = next_type
        and claimed_count < 10;
      if not found then
        raise exception using errcode = 'P0001', message = 'The Founding allocation for the selected plan is full.';
      end if;

      insert into public.founding_offer_claims (organization_id, plan_tier)
      values (new.id, next_type);

      new.billing_cohort := 'founding';
      new.is_founding_offer_eligible := true;
      new.monthly_amount := case next_type
        when 'showroom' then config.showroom_founding_amount
        when 'factory' then config.factory_founding_amount
        else config.shop_founding_amount
      end;
      update public.billing_offer_config
      set founding_slots_total = 10,
          founding_slots_claimed = least(10, founding_slots_claimed + 1),
          updated_at = now()
      where singleton;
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

create or replace function public.get_public_billing_offers()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with config_values as (
    select *
    from public.billing_offer_config
    where singleton
  ),
  plan_catalog as (
    select plan.plan_tier,
      plan.worker_band,
      coalesce(slots.claimed_count, 0)::integer as claimed_count,
      greatest(0, 10 - coalesce(slots.claimed_count, 0))::integer as remaining_count
    from config_values config
    cross join lateral (values
      ('shop'::text, config.shop_worker_band),
      ('showroom'::text, config.showroom_worker_band),
      ('factory'::text, config.factory_worker_band)
    ) as plan(plan_tier, worker_band)
    left join public.founding_offer_plan_slots slots on slots.plan_tier = plan.plan_tier
  )
  select jsonb_build_object(
    'plans', (
      select jsonb_agg(jsonb_build_object(
        'account_type', catalog.plan_tier,
        'worker_band', catalog.worker_band,
        'mrp_amount', standard_price.quoted_amount,
        'founding_amount', founding_price.quoted_amount,
        'founding_slots_claimed', catalog.claimed_count,
        'founding_slots_remaining', catalog.remaining_count,
        'is_founding_offer_eligible', catalog.remaining_count > 0,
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
    'founding_slots_by_plan', (
      select jsonb_object_agg(plan_tier, claimed_count)
      from plan_catalog
    ),
    'founding_slots_remaining_by_plan', (
      select jsonb_object_agg(plan_tier, remaining_count)
      from plan_catalog
    ),
    'founding_eligibility_by_plan', (
      select jsonb_object_agg(plan_tier, remaining_count > 0)
      from plan_catalog
    ),
    'payment_instructions', config.payment_instructions,
    'support_contact', config.support_contact
  )
  from config_values config;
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
  v_remaining := greatest(0, coalesce(
    nullif(offers -> 'founding_slots_remaining_by_plan' ->> shop.account_type, '')::integer,
    0
  ));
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

commit;
