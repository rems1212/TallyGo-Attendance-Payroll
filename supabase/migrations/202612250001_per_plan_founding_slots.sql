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
        'founding_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'shop' and price.cohort_type = 'founding' and price.billing_term_months = 1)
      ),
      jsonb_build_object(
        'account_type', 'showroom',
        'worker_band', config.showroom_worker_band,
        'mrp_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'showroom' and price.cohort_type = 'standard' and price.billing_term_months = 1),
        'founding_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'showroom' and price.cohort_type = 'founding' and price.billing_term_months = 1)
      ),
      jsonb_build_object(
        'account_type', 'factory',
        'worker_band', config.factory_worker_band,
        'mrp_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'factory' and price.cohort_type = 'standard' and price.billing_term_months = 1),
        'founding_amount', (select price.quoted_amount from public.billing_plan_prices price where price.plan_tier = 'factory' and price.cohort_type = 'founding' and price.billing_term_months = 1)
      )
    ),
    'founding_slots_total', 10,
    'founding_slots_claimed', least(10, config.founding_slots_claimed),
    'founding_slots_remaining', greatest(0, 10 - least(10, config.founding_slots_claimed)),
    'founding_slots_by_plan', jsonb_build_object(
      'shop', (
        select count(distinct payment.organization_id)
        from public.payment_submissions payment
        where payment.status = 'approved'
          and payment.cohort_type = 'founding'
          and payment.plan_tier = 'shop'
      ),
      'showroom', (
        select count(distinct payment.organization_id)
        from public.payment_submissions payment
        where payment.status = 'approved'
          and payment.cohort_type = 'founding'
          and payment.plan_tier = 'showroom'
      ),
      'factory', (
        select count(distinct payment.organization_id)
        from public.payment_submissions payment
        where payment.status = 'approved'
          and payment.cohort_type = 'founding'
          and payment.plan_tier = 'factory'
      )
    ),
    'payment_instructions', config.payment_instructions,
    'support_contact', config.support_contact
  )
  from public.billing_offer_config config
  where config.singleton;
$$;

revoke all on function public.get_public_billing_offers() from public;
grant execute on function public.get_public_billing_offers() to anon, authenticated;
