begin;

create index if not exists idx_payment_submissions_organization_payment_date
  on public.payment_submissions (organization_id, payment_date desc, created_at desc);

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
  admin_note text,
  term_amount numeric,
  catchup_amount numeric,
  overdue_days integer,
  valid_until_preview timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.billing_require_super_admin();
  return query
  select payment.id,
    payment.organization_id,
    coalesce(shop.shop_name, payment.organization_name_snapshot),
    payment.plan_tier,
    payment.quoted_amount,
    payment.mrp_amount,
    payment.is_founding_rate,
    payment.billing_term_months,
    payment.cohort_type,
    payment.discount_amount,
    payment.utr_reference,
    payment.payment_date,
    payment.proof_url,
    payment.submitted_by,
    payment.created_at,
    payment.status,
    payment.admin_note,
    payment.term_amount,
    payment.catchup_amount,
    payment.overdue_days,
    payment.valid_until_preview
  from public.payment_submissions payment
  left join public.shops shop on shop.id = payment.organization_id
  where payment.status = 'pending'
  order by payment.created_at desc;
end;
$$;

revoke all on function public.list_super_admin_payment_queue() from public, anon;
grant execute on function public.list_super_admin_payment_queue() to authenticated;

create or replace function public.get_super_admin_payment_statement(
  p_organization_id uuid,
  p_from_date date default null,
  p_to_date date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := statement_timestamp();
  shop public.shops%rowtype;
  term_price public.billing_plan_prices%rowtype;
  monthly_price numeric(12,2);
  expired_at timestamptz;
  overdue_days integer := 0;
  catchup_amount numeric(12,2) := 0;
  effective_start timestamptz;
  valid_until timestamptz;
  effective_status text;
  renewal_estimate jsonb;
  payment_rows jsonb;
  paid_total numeric(12,2) := 0;
  pending_total numeric(12,2) := 0;
  rejected_total numeric(12,2) := 0;
  approved_count bigint := 0;
  pending_count bigint := 0;
  rejected_count bigint := 0;
begin
  perform public.billing_require_super_admin();

  if p_organization_id is null then
    raise exception using errcode = '22023', message = 'Select an organisation for the payment statement.';
  end if;
  if p_from_date is not null and p_to_date is not null and p_from_date > p_to_date then
    raise exception using errcode = '22023', message = 'The start date must be on or before the end date.';
  end if;

  select * into shop
  from public.shops
  where id = p_organization_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Organisation was not found.';
  end if;

  effective_status := case
    when shop.billing_status in ('suspended', 'pending_delete', 'pending_verification')
      then shop.billing_status
    when shop.plan_activated_at is null and shop.trial_ends_at > v_now
      then 'trial'
    when shop.plan_activated_at is not null and shop.current_period_end > v_now
      then 'active'
    else 'expired'
  end;

  if shop.billing_status not in ('suspended', 'pending_delete') then
    select * into term_price
    from public.billing_plan_prices
    where cohort_type = shop.billing_cohort
      and plan_tier = shop.account_type
      and billing_term_months = 1;
    if not found then
      raise exception using errcode = 'P0001', message = 'The organisation renewal price is unavailable.';
    end if;
    monthly_price := term_price.quoted_amount;

    expired_at := coalesce(
      shop.expired_at,
      case
        when shop.plan_activated_at is null and shop.trial_ends_at < v_now then shop.trial_ends_at
        when shop.plan_activated_at is not null and shop.current_period_end < v_now then shop.current_period_end
        else null
      end
    );
    if expired_at is not null then
      overdue_days := greatest(
        0,
        (v_now at time zone 'Asia/Kolkata')::date
          - (expired_at at time zone 'Asia/Kolkata')::date
      );
      catchup_amount := round((monthly_price / 30) * overdue_days, 0);
    end if;

    effective_start := case
      when expired_at is not null then v_now
      else greatest(v_now, coalesce(shop.current_period_end, v_now))
    end;
    valid_until := effective_start + make_interval(months => 1);
    renewal_estimate := jsonb_build_object(
      'term_months', 1,
      'monthly_price', monthly_price,
      'missed_period_days', overdue_days,
      'missed_period_amount', catchup_amount,
      'term_amount', term_price.quoted_amount,
      'estimated_total', term_price.quoted_amount + catchup_amount,
      'effective_start', effective_start,
      'valid_until', valid_until,
      'generated_at', v_now
    );
  end if;

  select
    coalesce(sum(payment.quoted_amount) filter (where payment.status = 'approved'), 0),
    coalesce(sum(payment.quoted_amount) filter (where payment.status = 'pending'), 0),
    coalesce(sum(payment.quoted_amount) filter (where payment.status = 'rejected'), 0),
    count(*) filter (where payment.status = 'approved'),
    count(*) filter (where payment.status = 'pending'),
    count(*) filter (where payment.status = 'rejected')
  into paid_total, pending_total, rejected_total, approved_count, pending_count, rejected_count
  from public.payment_submissions payment
  where payment.organization_id = shop.id
    and (p_from_date is null or payment.payment_date >= p_from_date)
    and (p_to_date is null or payment.payment_date <= p_to_date);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', payment.id,
      'plan_tier', payment.plan_tier,
      'cohort_type', payment.cohort_type,
      'billing_term_months', payment.billing_term_months,
      'payment_date', payment.payment_date,
      'quoted_amount', payment.quoted_amount,
      'mrp_amount', payment.mrp_amount,
      'term_amount', payment.term_amount,
      'catchup_amount', payment.catchup_amount,
      'overdue_days', payment.overdue_days,
      'discount_amount', payment.discount_amount,
      'utr_reference', payment.utr_reference,
      'status', payment.status,
      'admin_note', payment.admin_note,
      'submitted_at', payment.created_at,
      'reviewed_at', payment.reviewed_at,
      'valid_until_preview', payment.valid_until_preview,
      'coverage_start', approval.metadata ->> 'effective_start_at',
      'coverage_end', approval.metadata ->> 'current_period_end'
    )
    order by payment.payment_date desc, payment.created_at desc
  ), '[]'::jsonb)
  into payment_rows
  from public.payment_submissions payment
  left join lateral (
    select audit.metadata
    from public.billing_audit_log audit
    where audit.organization_id = payment.organization_id
      and audit.action = 'payment_approved'
      and audit.metadata ->> 'payment_submission_id' = payment.id::text
    order by audit.created_at desc
    limit 1
  ) approval on true
  where payment.organization_id = shop.id
    and (p_from_date is null or payment.payment_date >= p_from_date)
    and (p_to_date is null or payment.payment_date <= p_to_date);

  return jsonb_build_object(
    'generated_at', v_now,
    'organization', jsonb_build_object(
      'id', shop.id,
      'name', shop.shop_name,
      'plan_tier', shop.account_type,
      'worker_band', shop.worker_band,
      'cohort_type', shop.billing_cohort,
      'billing_status', shop.billing_status,
      'effective_status', effective_status,
      'monthly_amount', shop.monthly_amount,
      'mrp_amount', shop.mrp_amount,
      'plan_activated_at', shop.plan_activated_at,
      'trial_starts_at', shop.trial_starts_at,
      'trial_ends_at', shop.trial_ends_at,
      'current_period_end', shop.current_period_end,
      'expired_at', shop.expired_at,
      'suspended_reason', shop.suspended_reason,
      'created_at', shop.created_at
    ),
    'date_range', jsonb_build_object(
      'from', p_from_date,
      'to', p_to_date
    ),
    'totals', jsonb_build_object(
      'paid_amount', paid_total,
      'pending_amount', pending_total,
      'rejected_amount', rejected_total,
      'approved_count', approved_count,
      'pending_count', pending_count,
      'rejected_count', rejected_count
    ),
    'renewal_estimate', renewal_estimate,
    'payments', payment_rows
  );
end;
$$;

revoke all on function public.get_super_admin_payment_statement(uuid, date, date) from public, anon;
grant execute on function public.get_super_admin_payment_statement(uuid, date, date) to authenticated;

notify pgrst, 'reload schema';
commit;
