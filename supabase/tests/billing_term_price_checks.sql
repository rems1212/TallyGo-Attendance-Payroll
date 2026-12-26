with expected(cohort_type, plan_tier, billing_term_months, base_amount, quoted_amount, discount_amount) as (
  values
    ('founding', 'shop', 1, 699::numeric, 499::numeric, 200::numeric),
    ('founding', 'shop', 6, 2994::numeric, 2745::numeric, 249::numeric),
    ('founding', 'shop', 12, 5988::numeric, 5489::numeric, 499::numeric),
    ('founding', 'showroom', 1, 1499::numeric, 1199::numeric, 300::numeric),
    ('founding', 'showroom', 6, 7194::numeric, 6695::numeric, 499::numeric),
    ('founding', 'showroom', 12, 14388::numeric, 13389::numeric, 999::numeric),
    ('founding', 'factory', 1, 2999::numeric, 2499::numeric, 500::numeric),
    ('founding', 'factory', 6, 14994::numeric, 13995::numeric, 999::numeric),
    ('founding', 'factory', 12, 29988::numeric, 27989::numeric, 1999::numeric),
    ('standard', 'shop', 1, 699::numeric, 699::numeric, 0::numeric),
    ('standard', 'shop', 6, 4194::numeric, 3775::numeric, 419::numeric),
    ('standard', 'shop', 12, 8388::numeric, 7130::numeric, 1258::numeric),
    ('standard', 'showroom', 1, 1499::numeric, 1499::numeric, 0::numeric),
    ('standard', 'showroom', 6, 8994::numeric, 8095::numeric, 899::numeric),
    ('standard', 'showroom', 12, 17988::numeric, 15290::numeric, 2698::numeric),
    ('standard', 'factory', 1, 2999::numeric, 2999::numeric, 0::numeric),
    ('standard', 'factory', 6, 17994::numeric, 16195::numeric, 1799::numeric),
    ('standard', 'factory', 12, 35988::numeric, 30590::numeric, 5398::numeric)
),
discrepancies as (
  (select * from expected
   except
   select cohort_type, plan_tier, billing_term_months, base_amount, quoted_amount, discount_amount
   from public.billing_plan_prices)
  union all
  (select cohort_type, plan_tier, billing_term_months, base_amount, quoted_amount, discount_amount
   from public.billing_plan_prices
   except
   select * from expected)
),
approval_rpc as (
  select coalesce(pg_get_functiondef(to_regprocedure('public.review_billing_payment(uuid, text, text)')), '') as definition
),
registration_rpc as (
  select coalesce(pg_get_functiondef(to_regprocedure('public.initialize_shop_billing_fields()')), '') as definition
),
violations(check_name, detail) as (
  select 'price_schedule', concat(cohort_type, '/', plan_tier, '/', billing_term_months, ': expected ', quoted_amount, ' / ', discount_amount, ' off')
  from discrepancies
  union all
  select 'price_table_access', 'Direct client SELECT must remain revoked.'
  where has_table_privilege('anon', 'public.billing_plan_prices', 'select')
     or has_table_privilege('authenticated', 'public.billing_plan_prices', 'select')
  union all
  select 'payment_rpc_term', 'submit_billing_payment must accept p_billing_term_months.'
  where not exists (
    select 1 from pg_proc
    where oid = to_regprocedure('public.submit_billing_payment(uuid, text, smallint, text, date, text)')
      and proargnames @> array['p_billing_term_months']
  )
  union all
  select 'per_plan_slot_state', 'Each plan must have one slot counter matching its allocation ledger.'
  where (select count(*) from public.founding_offer_plan_slots) <> 3
     or exists (
       select 1
       from public.founding_offer_plan_slots slots
       where slots.claimed_count <> (
         select count(*)::integer
         from public.founding_offer_claims claims
         where claims.plan_tier = slots.plan_tier
       )
     )
  union all
  select 'registration_slot_enforcement', 'Registration must lock the selected plan counter and conditionally cap it at 10 without using the legacy global counter.'
  from registration_rpc
  where definition not ilike '%founding_offer_plan_slots%'
     or definition not ilike '%for update%'
     or definition not ilike '%claimed_count < 10%'
     or definition ilike '%if config.founding_slots_claimed <%'
  union all
  select 'approval_rpc_policy', 'Approval must preserve Super Admin auth, validate locked-cohort prices, and apply the requested term without a global eligibility cap.'
  from approval_rpc
  where definition not like '%billing_term_months%'
     or definition not like '%billing_plan_prices%'
     or definition not like '%shop.billing_cohort%'
     or definition not like '%billing_require_super_admin%'
     or definition not like '%make_interval%'
)
select check_name, detail
from violations
order by check_name, detail;
