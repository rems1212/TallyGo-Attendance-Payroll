begin;

create table if not exists public.billing_plan_prices (
  cohort_type text not null check (cohort_type in ('founding', 'standard')),
  plan_tier text not null check (plan_tier in ('shop', 'showroom', 'factory')),
  billing_term_months smallint not null check (billing_term_months in (1, 6, 12)),
  base_amount numeric(12,2) not null check (base_amount > 0),
  quoted_amount numeric(12,2) not null check (quoted_amount > 0),
  discount_amount numeric(12,2) not null check (discount_amount >= 0),
  primary key (cohort_type, plan_tier, billing_term_months),
  check (base_amount - quoted_amount = discount_amount)
);

alter table public.billing_plan_prices enable row level security;
revoke all on public.billing_plan_prices from public, anon, authenticated;
grant all on public.billing_plan_prices to service_role;

insert into public.billing_plan_prices (
  cohort_type, plan_tier, billing_term_months, base_amount, quoted_amount, discount_amount
) values
  ('founding', 'shop', 1, 699, 499, 200),
  ('founding', 'shop', 6, 2994, 2745, 249),
  ('founding', 'shop', 12, 5988, 5489, 499),
  ('founding', 'showroom', 1, 1499, 1199, 300),
  ('founding', 'showroom', 6, 7194, 6695, 499),
  ('founding', 'showroom', 12, 14388, 13389, 999),
  ('founding', 'factory', 1, 2999, 2499, 500),
  ('founding', 'factory', 6, 14994, 13995, 999),
  ('founding', 'factory', 12, 29988, 27989, 1999),
  ('standard', 'shop', 1, 699, 699, 0),
  ('standard', 'shop', 6, 4194, 3775, 419),
  ('standard', 'shop', 12, 8388, 7130, 1258),
  ('standard', 'showroom', 1, 1499, 1499, 0),
  ('standard', 'showroom', 6, 8994, 8095, 899),
  ('standard', 'showroom', 12, 17988, 15290, 2698),
  ('standard', 'factory', 1, 2999, 2999, 0),
  ('standard', 'factory', 6, 17994, 16195, 1799),
  ('standard', 'factory', 12, 35988, 30590, 5398)
on conflict (cohort_type, plan_tier, billing_term_months) do update
set base_amount = excluded.base_amount,
    quoted_amount = excluded.quoted_amount,
    discount_amount = excluded.discount_amount;

update public.billing_offer_config
set founding_slots_total = 10,
    founding_slots_claimed = least(10, founding_slots_claimed),
    shop_mrp_amount = 699,
    shop_founding_amount = 499,
    showroom_mrp_amount = 1499,
    showroom_founding_amount = 1199,
    factory_mrp_amount = 2999,
    factory_founding_amount = 2499,
    updated_at = now()
where singleton;

alter table public.payment_submissions
  add column if not exists billing_term_months smallint,
  add column if not exists cohort_type text,
  add column if not exists discount_amount numeric(12,2);

update public.payment_submissions
set billing_term_months = coalesce(billing_term_months, 1),
    cohort_type = coalesce(cohort_type, case when is_founding_rate then 'founding' else 'standard' end),
    discount_amount = coalesce(discount_amount, greatest(0, mrp_amount - quoted_amount));

alter table public.payment_submissions
  alter column billing_term_months set default 1,
  alter column billing_term_months set not null,
  alter column cohort_type set default 'standard',
  alter column cohort_type set not null,
  alter column discount_amount set default 0,
  alter column discount_amount set not null,
  drop constraint if exists payment_submissions_billing_term_months_check,
  drop constraint if exists payment_submissions_cohort_type_check,
  add constraint payment_submissions_billing_term_months_check
    check (billing_term_months in (1, 6, 12)),
  add constraint payment_submissions_cohort_type_check
    check (cohort_type in ('founding', 'standard'));

update public.payment_submissions
set discount_amount = greatest(0, billing_plan_prices.base_amount - payment_submissions.quoted_amount)
from public.billing_plan_prices
where billing_plan_prices.cohort_type = payment_submissions.cohort_type
  and billing_plan_prices.plan_tier = payment_submissions.plan_tier
  and billing_plan_prices.billing_term_months = payment_submissions.billing_term_months
  and payment_submissions.discount_amount = 0;

update public.billing_offer_config config
set founding_slots_claimed = least(10, greatest(
      config.founding_slots_claimed,
      (select count(distinct payment.organization_id)
       from public.payment_submissions payment
       where payment.status = 'approved'
         and payment.cohort_type = 'founding')
    )),
    updated_at = now()
where config.singleton;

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
        'mrp_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'shop' and price.cohort_type = 'standard' and price.billing_term_months = 1),
        'founding_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'shop' and price.cohort_type = 'founding' and price.billing_term_months = 1),
        'term_prices', (
          select jsonb_agg(jsonb_build_object(
            'cohort_type', price.cohort_type,
            'billing_term_months', price.billing_term_months,
            'base_amount', price.base_amount,
            'quoted_amount', price.quoted_amount,
            'discount_amount', price.discount_amount
          ) order by price.cohort_type, price.billing_term_months)
          from public.billing_plan_prices price where price.plan_tier = 'shop'
        )
      ),
      jsonb_build_object(
        'account_type', 'showroom',
        'worker_band', config.showroom_worker_band,
        'mrp_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'showroom' and price.cohort_type = 'standard' and price.billing_term_months = 1),
        'founding_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'showroom' and price.cohort_type = 'founding' and price.billing_term_months = 1),
        'term_prices', (
          select jsonb_agg(jsonb_build_object(
            'cohort_type', price.cohort_type,
            'billing_term_months', price.billing_term_months,
            'base_amount', price.base_amount,
            'quoted_amount', price.quoted_amount,
            'discount_amount', price.discount_amount
          ) order by price.cohort_type, price.billing_term_months)
          from public.billing_plan_prices price where price.plan_tier = 'showroom'
        )
      ),
      jsonb_build_object(
        'account_type', 'factory',
        'worker_band', config.factory_worker_band,
        'mrp_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'factory' and price.cohort_type = 'standard' and price.billing_term_months = 1),
        'founding_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'factory' and price.cohort_type = 'founding' and price.billing_term_months = 1),
        'term_prices', (
          select jsonb_agg(jsonb_build_object(
            'cohort_type', price.cohort_type,
            'billing_term_months', price.billing_term_months,
            'base_amount', price.base_amount,
            'quoted_amount', price.quoted_amount,
            'discount_amount', price.discount_amount
          ) order by price.cohort_type, price.billing_term_months)
          from public.billing_plan_prices price where price.plan_tier = 'factory'
        )
      )
    ),
    'founding_slots_total', 10,
    'founding_slots_claimed', least(10, config.founding_slots_claimed),
    'founding_slots_remaining', greatest(0, 10 - least(10, config.founding_slots_claimed)),
    'payment_instructions', config.payment_instructions,
    'support_contact', config.support_contact
  )
  from public.billing_offer_config config
  where config.singleton;
$$;

revoke all on function public.get_public_billing_offers() from public;
grant execute on function public.get_public_billing_offers() to anon, authenticated;

drop function if exists public.submit_billing_payment(uuid, text, text, date, text);
drop function if exists public.submit_billing_payment(uuid, text, smallint, text, date, text);

create function public.submit_billing_payment(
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
  config public.billing_offer_config%rowtype;
  price public.billing_plan_prices%rowtype;
  standard_price public.billing_plan_prices%rowtype;
  v_cohort text;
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
  if exists (
    select 1 from public.payment_submissions
    where lower(utr_reference) = lower(v_reference)
  ) then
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
  if exists (
    select 1 from public.payment_submissions
    where organization_id = shop.id and status = 'pending'
  ) then
    raise exception using errcode = 'P0001', message = 'A payment submission is already pending approval.';
  end if;

  select * into config from public.billing_offer_config where singleton for share;
  v_cohort := case
    when shop.is_founding_offer then 'founding'
    when shop.plan_activated_at is null
      and shop.is_founding_offer_eligible
      and config.founding_slots_claimed < 10 then 'founding'
    else 'standard'
  end;
  select * into price
  from public.billing_plan_prices
  where cohort_type = v_cohort
    and plan_tier = p_plan_tier
    and billing_term_months = p_billing_term_months;
  if not found then
    raise exception using errcode = '22023', message = 'The selected billing price is unavailable.';
  end if;
  select * into standard_price
  from public.billing_plan_prices
  where cohort_type = 'standard'
    and plan_tier = p_plan_tier
    and billing_term_months = 1;

  insert into public.payment_submissions (
    organization_id, organization_name_snapshot, submitted_by, plan_tier,
    quoted_amount, mrp_amount, is_founding_rate, billing_term_months,
    cohort_type, discount_amount, utr_reference, payment_date, proof_url
  ) values (
    shop.id, shop.shop_name, actor_id, p_plan_tier,
    price.quoted_amount, standard_price.quoted_amount,
    v_cohort = 'founding', p_billing_term_months, v_cohort,
    price.discount_amount, v_reference, p_payment_date, nullif(btrim(p_proof_url), '')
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
      'plan_tier', p_plan_tier,
      'billing_term_months', p_billing_term_months,
      'cohort_type', v_cohort,
      'quoted_amount', price.quoted_amount,
      'discount_amount', price.discount_amount
    )
  );
  return v_payment_id;
end;
$$;

revoke all on function public.submit_billing_payment(uuid, text, smallint, text, date, text) from public, anon;
grant execute on function public.submit_billing_payment(uuid, text, smallint, text, date, text) to authenticated;

drop function if exists public.list_super_admin_payment_queue();
create function public.list_super_admin_payment_queue()
returns table (
  id uuid,
  organization_id uuid,
  organization_name text,
  plan_tier text,
  quoted_amount numeric,
  mrp_amount numeric,
  is_founding_rate boolean,
  billing_term_months smallint,
  cohort_type text,
  discount_amount numeric,
  utr_reference text,
  payment_date date,
  proof_url text,
  submitted_by uuid,
  created_at timestamptz,
  status text,
  admin_note text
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
    payment.is_founding_rate, payment.billing_term_months, payment.cohort_type,
    payment.discount_amount, payment.utr_reference, payment.payment_date,
    payment.proof_url, payment.submitted_by, payment.created_at,
    payment.status, payment.admin_note
  from public.payment_submissions payment
  left join public.shops shop on shop.id = payment.organization_id
  where payment.status = 'pending'
  order by payment.created_at desc;
end;
$$;

revoke all on function public.list_super_admin_payment_queue() from public, anon;
grant execute on function public.list_super_admin_payment_queue() to authenticated;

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
  price public.billing_plan_prices%rowtype;
  standard_price public.billing_plan_prices%rowtype;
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

  select * into payment from public.payment_submissions where id = p_payment_id for update;
  if not found or payment.status <> 'pending' then
    raise exception using errcode = 'P0002', message = 'Pending payment submission was not found.';
  end if;
  select * into shop from public.shops where id = payment.organization_id for update;
  if not found or shop.billing_status in ('suspended', 'pending_delete') then
    raise exception using errcode = '42501', message = 'Workspace must be reactivated before payment review.';
  end if;

  if p_decision = 'approve' then
    select * into price
    from public.billing_plan_prices
    where cohort_type = payment.cohort_type
      and plan_tier = payment.plan_tier
      and billing_term_months = payment.billing_term_months;
    if not found
      or payment.quoted_amount is distinct from price.quoted_amount
      or payment.discount_amount is distinct from price.discount_amount then
      raise exception using errcode = '22023', message = 'Submitted amount does not match the server pricing table.';
    end if;
    select * into standard_price
    from public.billing_plan_prices
    where cohort_type = 'standard'
      and plan_tier = payment.plan_tier
      and billing_term_months = 1;
    if payment.mrp_amount is distinct from standard_price.quoted_amount then
      raise exception using errcode = '22023', message = 'Submitted list price does not match the server pricing table.';
    end if;

    select * into config from public.billing_offer_config where singleton for update;
    if payment.cohort_type = 'founding' and not shop.is_founding_offer then
      if config.founding_slots_claimed >= 10 then
        raise exception using errcode = 'P0001', message = 'All 10 founding subscriptions have been claimed. Reject this submission and ask the owner to resubmit at the standard rate.';
      end if;
      update public.billing_offer_config
      set founding_slots_claimed = founding_slots_claimed + 1,
          founding_slots_total = 10,
          updated_at = now()
      where singleton and founding_slots_claimed < 10;
      if not found then
        raise exception using errcode = 'P0001', message = 'All 10 founding subscriptions have been claimed.';
      end if;
    end if;

    v_period_end := greatest(now(), coalesce(shop.current_period_end, now()))
      + make_interval(months => payment.billing_term_months::integer);
    update public.shops
    set billing_status = 'active',
        plan_status = 'active',
        account_type = payment.plan_tier,
        worker_band = case payment.plan_tier
          when 'showroom' then config.showroom_worker_band
          when 'factory' then config.factory_worker_band
          else config.shop_worker_band
        end,
        current_period_end = v_period_end,
        plan_activated_at = coalesce(plan_activated_at, now()),
        monthly_amount = payment.quoted_amount / payment.billing_term_months,
        mrp_amount = standard_price.quoted_amount,
        is_founding_offer = payment.cohort_type = 'founding',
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

    if (select founding_slots_claimed >= 10 from public.billing_offer_config where singleton) then
      update public.shops set is_founding_offer_eligible = false where plan_activated_at is null;
    end if;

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
        'discount_amount', payment.discount_amount,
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

create or replace function public.update_billing_offer_config(p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
begin
  perform public.billing_require_super_admin();
  if jsonb_typeof(p_config) <> 'object' then
    raise exception using errcode = '22023', message = 'Billing settings are invalid.';
  end if;
  if coalesce(nullif(p_config ->> 'founding_slots_total', '')::integer, 10) <> 10 then
    raise exception using errcode = '22023', message = 'The founding offer is limited to the first 10 approved subscriptions.';
  end if;

  update public.billing_offer_config
  set founding_slots_total = 10,
      payment_instructions = left(coalesce(p_config ->> 'payment_instructions', payment_instructions), 2000),
      support_contact = left(coalesce(p_config ->> 'support_contact', support_contact), 200),
      updated_at = now()
  where singleton;

  insert into public.billing_audit_log (actor_user_id, action, metadata)
  values (
    actor_id, 'billing_offer_config_updated',
    jsonb_build_object('founding_slots_total', 10)
  );
  return public.get_public_billing_offers();
end;
$$;

revoke all on function public.update_billing_offer_config(jsonb) from public, anon;
grant execute on function public.update_billing_offer_config(jsonb) to authenticated;

commit;
