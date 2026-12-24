begin;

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
  v_mrp numeric(12,2);
  v_quote numeric(12,2);
  v_is_founding boolean;
  v_reference text;
  v_payment_id uuid;
begin
  if actor_id is null then
    raise exception using errcode = '42501', message = 'Authentication required.';
  end if;
  if p_plan_tier not in ('shop', 'showroom', 'factory') then
    raise exception using errcode = '22023', message = 'Invalid subscription plan.';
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
    select 1
    from public.payment_submissions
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
    select 1
    from public.payment_submissions
    where organization_id = shop.id and status = 'pending'
  ) then
    raise exception using errcode = 'P0001', message = 'A payment submission is already pending approval.';
  end if;

  select * into config
  from public.billing_offer_config
  where singleton
  for share;

  v_mrp := case p_plan_tier
    when 'showroom' then config.showroom_mrp_amount
    when 'factory' then config.factory_mrp_amount
    else config.shop_mrp_amount
  end;
  v_is_founding := (
    shop.plan_activated_at is null
    and shop.is_founding_offer_eligible
    and config.founding_slots_claimed < config.founding_slots_total
  );
  v_quote := case
    when v_is_founding then case p_plan_tier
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
    shop.id, shop.shop_name, actor_id, p_plan_tier,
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
      'plan_tier', p_plan_tier,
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
        raise exception using errcode = 'P0001', message = 'Founding offer slots are full; reject this submission and ask the owner to resubmit at the current rate.';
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
        account_type = payment.plan_tier,
        worker_band = case payment.plan_tier
          when 'showroom' then (select showroom_worker_band from public.billing_offer_config where singleton)
          when 'factory' then (select factory_worker_band from public.billing_offer_config where singleton)
          else (select shop_worker_band from public.billing_offer_config where singleton)
        end,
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
      when shop.plan_activated_at is not null then 'active'
      else 'trial'
    end;
    update public.shops
    set billing_status = v_status,
        plan_status = v_status,
        suspended_reason = null,
        suspended_at = null,
        updated_at = now()
    where id = shop.id;

    insert into public.billing_audit_log (
      organization_id, organization_name_snapshot, actor_user_id, action, metadata
    ) values (
      shop.id, shop.shop_name, actor_id, 'payment_rejected',
      jsonb_build_object('payment_submission_id', payment.id, 'admin_note', left(btrim(p_admin_note), 1000))
    );
  end if;

  return jsonb_build_object(
    'status', v_status,
    'payment_id', payment.id,
    'plan_tier', payment.plan_tier
  );
end;
$$;

revoke all on function public.review_billing_payment(uuid, text, text) from public, anon;
grant execute on function public.review_billing_payment(uuid, text, text) to authenticated;

commit;
