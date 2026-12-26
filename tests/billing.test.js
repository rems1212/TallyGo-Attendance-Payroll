import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getBillingPlanQuote,
  getBillingPresentation,
  getApprovedPeriodEnd,
  getBillingAccess,
  getPublicOfferCohort,
  getPublicPlanPrice,
  getFoundingSlotsRemaining,
  isFoundingEligibleForPlan,
  getInitialBillingPlanTier,
  getRenewalCatchupAmount,
  getRenewalGapDays,
} from '../src/utils/billing.js'

const migrationUrl = new URL('../supabase/migrations/202612230002_assisted_billing_lifecycle.sql', import.meta.url)
const selectablePlansMigrationUrl = new URL('../supabase/migrations/202612240001_selectable_billing_plans.sql', import.meta.url)
const billingTermsMigrationUrl = new URL('../supabase/migrations/202612240002_billing_terms_and_server_pricing.sql', import.meta.url)
const ownerBillingUrl = new URL('../src/features/auth/OwnerBilling.jsx', import.meta.url)
const ownerDashboardUrl = new URL('../src/features/auth/OwnerDashboard.jsx', import.meta.url)
const workerAuthUrl = new URL('../supabase/functions/worker-auth/index.ts', import.meta.url)
const lockedRenewalMigrationUrl = new URL('../supabase/migrations/202612250002_locked_plans_and_gap_renewal.sql', import.meta.url)
const perPlanEnforcementMigrationUrl = new URL('../supabase/migrations/202612260001_per_plan_founding_offer_enforcement.sql', import.meta.url)

test('the 10-day trial is allowed through its exact end timestamp, then expires', () => {
  const end = new Date('2026-12-11T00:00:00.000Z')
  const shop = { billing_status: 'trial', trial_ends_at: end.toISOString() }

  assert.equal(getBillingAccess(shop, end).effectiveStatus, 'trial')
  assert.equal(getBillingAccess(shop, new Date(end.getTime() + 1)).effectiveStatus, 'expired')
})

test('expiry warning includes three days and excludes four days and expired plans', () => {
  const now = new Date('2026-12-01T00:00:00.000Z')
  const activeUntil = (days) => ({
    billing_status: 'active',
    plan_activated_at: '2026-11-01T00:00:00.000Z',
    current_period_end: new Date(now.getTime() + days * 86400000).toISOString(),
  })

  assert.equal(getBillingAccess(activeUntil(3), now).expiringSoon, true)
  assert.equal(getBillingAccess(activeUntil(4), now).expiringSoon, false)
  assert.equal(getBillingAccess(activeUntil(-1), now).expiringSoon, false)
})

test('suspension and pending deletion override otherwise valid trial dates', () => {
  const trial = { billing_status: 'trial', trial_ends_at: '2027-01-01T00:00:00.000Z' }

  assert.deepEqual(
    [getBillingAccess({ ...trial, billing_status: 'suspended' }).effectiveStatus,
      getBillingAccess({ ...trial, billing_status: 'pending_delete' }).effectiveStatus],
    ['suspended', 'pending_delete'],
  )
})

test('founding offers disappear after activation and cannot exceed ten claimed slots', () => {
  const trial = {
    billing_status: 'trial',
    trial_ends_at: '2027-01-01T00:00:00.000Z',
    is_founding_offer_eligible: true,
    founding_slots_remaining: 1,
  }

  assert.equal(getBillingAccess(trial).offerCardsVisible, false)
  assert.equal(getBillingAccess(trial).foundingOfferEligible, true)
  assert.equal(getBillingAccess({
    ...trial,
    plan_activated_at: '2026-12-01T00:00:00.000Z',
  }).offerCardsVisible, false)
  assert.equal(getBillingAccess({
    ...trial,
    billing_status: 'active',
    plan_activated_at: '2026-12-01T00:00:00.000Z',
  }).offerCardsVisible, false)
  assert.equal(getFoundingSlotsRemaining(10, 10), 0)
  assert.equal(getFoundingSlotsRemaining(10, 7), 3)
})

test('Founding eligibility and displayed cohort price close independently at 10 slots per plan', async () => {
  const offers = [
    {
      account_type: 'shop',
      founding_slots_claimed: 9,
      founding_slots_remaining: 1,
      is_founding_offer_eligible: true,
      founding_amount: 499,
      mrp_amount: 699,
      term_prices: [
        { cohort_type: 'founding', billing_term_months: 1, quoted_amount: 499 },
        { cohort_type: 'founding', billing_term_months: 6, quoted_amount: 2745 },
        { cohort_type: 'founding', billing_term_months: 12, quoted_amount: 5489 },
        { cohort_type: 'standard', billing_term_months: 1, quoted_amount: 699 },
        { cohort_type: 'standard', billing_term_months: 6, quoted_amount: 3775 },
        { cohort_type: 'standard', billing_term_months: 12, quoted_amount: 7130 },
      ],
    },
    {
      account_type: 'showroom',
      founding_slots_claimed: 10,
      founding_slots_remaining: 0,
      is_founding_offer_eligible: false,
      founding_amount: 1199,
      mrp_amount: 1499,
      term_prices: [
        { cohort_type: 'founding', billing_term_months: 1, quoted_amount: 1199 },
        { cohort_type: 'founding', billing_term_months: 6, quoted_amount: 6695 },
        { cohort_type: 'founding', billing_term_months: 12, quoted_amount: 13389 },
        { cohort_type: 'standard', billing_term_months: 1, quoted_amount: 1499 },
        { cohort_type: 'standard', billing_term_months: 6, quoted_amount: 8095 },
        { cohort_type: 'standard', billing_term_months: 12, quoted_amount: 15290 },
      ],
    },
  ]
  const [ownerBilling, entryModal, adminBilling] = await Promise.all([
    readFile(ownerBillingUrl, 'utf8'),
    readFile(new URL('../src/features/auth/OwnerBillingEntryModal.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/features/auth/SuperAdminBilling.jsx', import.meta.url), 'utf8'),
  ])
  const [openPlan, fullPlan] = offers

  assert.equal(isFoundingEligibleForPlan(openPlan), true)
  assert.equal(getPublicOfferCohort(openPlan), 'founding')
  assert.equal(getPublicPlanPrice(openPlan), 499)
  assert.deepEqual([1, 6, 12].map((term) => (
    getBillingPlanQuote(offers, getPublicOfferCohort(openPlan), 'shop', term)?.quoted_amount
  )), [499, 2745, 5489])

  assert.equal(isFoundingEligibleForPlan(fullPlan), false)
  assert.equal(getPublicOfferCohort(fullPlan), 'standard')
  assert.equal(getPublicPlanPrice(fullPlan), 1499)
  assert.deepEqual([1, 6, 12].map((term) => (
    getBillingPlanQuote(offers, getPublicOfferCohort(fullPlan), 'showroom', term)?.quoted_amount
  )), [1499, 8095, 15290])

  assert.equal(getPublicOfferCohort(offers[0]), 'founding')
  assert.match(ownerBilling, /formatCurrency\(getPublicPlanPrice\(plan\)\)/)
  assert.match(entryModal, /getBillingPlanQuote\(plans, planCohort, plan\.account_type, 1\)/)
  assert.match(adminBilling, /isFoundingEligibleForPlan\(plan\)[\s\S]*?Current price:/)
})

test('payment approval extends from the later of now or the existing period end', () => {
  const now = new Date('2026-12-01T00:00:00.000Z')
  assert.equal(
    getApprovedPeriodEnd('2026-12-20T00:00:00.000Z', now),
    '2027-01-20T00:00:00.000Z',
  )
  assert.equal(
    getApprovedPeriodEnd('2026-11-20T00:00:00.000Z', now),
    '2027-01-01T00:00:00.000Z',
  )
  assert.equal(
    getApprovedPeriodEnd('2026-12-31T12:30:00.000Z', now, 6),
    '2027-06-30T12:30:00.000Z',
  )
})

test('billing migration enforces AAL2 lifecycle RPCs, restrictive access policies, and server-side slot locks', async () => {
  const sql = await readFile(migrationUrl, 'utf8')
  assert.match(sql, /auth\.jwt\(\)\s*->>\s*'aal'/i)
  assert.match(sql, /=\s*'aal2'/i)
  assert.match(sql, /AS RESTRICTIVE/i)
  assert.match(sql, /FOR UPDATE/i)
  assert.match(sql, /founding_slots_claimed\s*>=\s*config\.founding_slots_total/i)
  assert.match(sql, /greatest\(now\(\),\s*coalesce\(shop\.current_period_end,\s*now\(\)\)\)\s*\+\s*interval '30 days'/i)
  assert.match(sql, /guard_shop_billing_fields/i)
  assert.match(sql, /SECURITY DEFINER/i)

  const approvalStart = sql.indexOf('create or replace function public.review_billing_payment')
  const approvalEnd = sql.indexOf('create or replace function public.extend_shop_trial', approvalStart)
  const approvalFunction = sql.slice(approvalStart, approvalEnd)
  assert.match(approvalFunction, /from public\.billing_offer_config[\s\S]*?for update/i)
})

test('selectable billing migration validates plans and updates the approved workspace plan', async () => {
  const sql = await readFile(selectablePlansMigrationUrl, 'utf8')
  assert.match(sql, /p_plan_tier not in \('shop', 'showroom', 'factory'\)/i)
  assert.match(sql, /plan_tier,\s*\n\s*v_quote,\s*v_mrp/i)
  assert.match(sql, /account_type = payment\.plan_tier/i)
  assert.match(sql, /review_billing_payment/i)
})

test('server price lookup returns exact founding and standard term totals without client pricing math', () => {
  const catalog = [{
    account_type: 'shop',
    term_prices: [
      { cohort_type: 'founding', billing_term_months: 1, base_amount: 699, quoted_amount: 499, discount_amount: 200 },
      { cohort_type: 'founding', billing_term_months: 6, base_amount: 2994, quoted_amount: 2745, discount_amount: 249 },
      { cohort_type: 'founding', billing_term_months: 12, base_amount: 5988, quoted_amount: 5489, discount_amount: 499 },
      { cohort_type: 'standard', billing_term_months: 1, base_amount: 699, quoted_amount: 699, discount_amount: 0 },
      { cohort_type: 'standard', billing_term_months: 6, base_amount: 4194, quoted_amount: 3775, discount_amount: 419 },
      { cohort_type: 'standard', billing_term_months: 12, base_amount: 8388, quoted_amount: 7130, discount_amount: 1258 },
    ],
  }]

  assert.equal(getBillingPlanQuote(catalog, 'founding', 'shop', 6).quoted_amount, 2745)
  assert.equal(getBillingPlanQuote(catalog, 'founding', 'shop', 12).discount_amount, 499)
  assert.equal(getBillingPlanQuote(catalog, 'standard', 'shop', 6).quoted_amount, 3775)
  assert.equal(getBillingPlanQuote(catalog, 'standard', 'shop', 12).quoted_amount, 7130)
  assert.equal(getBillingPlanQuote(catalog, 'founding', 'factory', 6), null)
})

test('registered subscription plan stays locked and selectable tier cards are removed', async () => {
  const [ownerBilling, ownerDashboard] = await Promise.all([
    readFile(ownerBillingUrl, 'utf8'),
    readFile(ownerDashboardUrl, 'utf8'),
  ])

  assert.equal(getInitialBillingPlanTier('showroom', null, [{ account_type: 'showroom' }]), 'showroom')
  assert.match(ownerBilling, /Your plan is locked/)
  assert.match(ownerBilling, /const selectedPlanTier = state\.account_type/)
  assert.doesNotMatch(ownerBilling, /onClick=\{\(\) => setSelectedPlanTier/)
  assert.doesNotMatch(ownerDashboard, /preferredPlanTier|choosePopupPlan/)
})

test('all 18 cohort and plan prices match the requested fixed server schedule', async () => {
  const sql = await readFile(billingTermsMigrationUrl, 'utf8')
  const rows = [...sql.matchAll(/\('(founding|standard)', '(shop|showroom|factory)', (1|6|12), (\d+), (\d+), (\d+)\)/g)]
    .map(([, cohort, tier, term, base, total, discount]) => [cohort, tier, Number(term), Number(base), Number(total), Number(discount)])
  const expected = [
    ['founding', 'shop', 1, 699, 499, 200], ['founding', 'shop', 6, 2994, 2745, 249], ['founding', 'shop', 12, 5988, 5489, 499],
    ['founding', 'showroom', 1, 1499, 1199, 300], ['founding', 'showroom', 6, 7194, 6695, 499], ['founding', 'showroom', 12, 14388, 13389, 999],
    ['founding', 'factory', 1, 2999, 2499, 500], ['founding', 'factory', 6, 14994, 13995, 999], ['founding', 'factory', 12, 29988, 27989, 1999],
    ['standard', 'shop', 1, 699, 699, 0], ['standard', 'shop', 6, 4194, 3775, 419], ['standard', 'shop', 12, 8388, 7130, 1258],
    ['standard', 'showroom', 1, 1499, 1499, 0], ['standard', 'showroom', 6, 8994, 8095, 899], ['standard', 'showroom', 12, 17988, 15290, 2698],
    ['standard', 'factory', 1, 2999, 2999, 0], ['standard', 'factory', 6, 17994, 16195, 1799], ['standard', 'factory', 12, 35988, 30590, 5398],
  ]

  assert.deepEqual(rows, expected)
})

test('billing period selector uses the shared select and updates from server quotes', async () => {
  const ownerBilling = await readFile(ownerBillingUrl, 'utf8')
  const plan = {
    account_type: 'shop',
    term_prices: [
      { cohort_type: 'founding', billing_term_months: 1, quoted_amount: 499 },
      { cohort_type: 'founding', billing_term_months: 6, quoted_amount: 2745 },
      { cohort_type: 'founding', billing_term_months: 12, quoted_amount: 5489 },
      { cohort_type: 'standard', billing_term_months: 1, quoted_amount: 699 },
      { cohort_type: 'standard', billing_term_months: 6, quoted_amount: 3775 },
      { cohort_type: 'standard', billing_term_months: 12, quoted_amount: 7130 },
    ],
  }

  assert.match(ownerBilling, /<SelectField className="field-input" aria-label="Billing period"/)
  assert.match(ownerBilling, /setBillingTerm\(Number\(event\.target\.value\)\)/)
  assert.match(ownerBilling, /p_billing_term_months: billingTerm/)
  assert.match(ownerBilling, /supabase\.rpc\('get_shop_renewal_quote'/)
  for (const option of ['1 Month', '6 Months', '12 Months']) assert.ok(ownerBilling.includes(option))
  assert.deepEqual([1, 6, 12].map((term) => getBillingPlanQuote([plan], 'founding', 'shop', term)?.quoted_amount), [499, 2745, 5489])
  assert.deepEqual([1, 6, 12].map((term) => getBillingPlanQuote([plan], 'standard', 'shop', term)?.quoted_amount), [699, 3775, 7130])
})

test('the regular inline subscription keeps logout in the dashboard header only', async () => {
  const [ownerBilling, ownerDashboard] = await Promise.all([
    readFile(ownerBillingUrl, 'utf8'),
    readFile(ownerDashboardUrl, 'utf8'),
  ])
  assert.match(ownerBilling, /showLogout && onLogout/)
  assert.match(ownerDashboard, /onLogout=\{logout\}\s+showLogout/)
  const subscriptionSection = ownerDashboard.slice(ownerDashboard.indexOf("{tab === 'subscription' &&"))
  assert.doesNotMatch(subscriptionSection, /onLogout=\{logout\}/)
})

test('locked billing RPCs retain registered plan/cohort prices without a global eligibility cap', async () => {
  const sql = await readFile(lockedRenewalMigrationUrl, 'utf8')
  const submitStart = sql.indexOf('create or replace function public.submit_billing_payment')
  const submitRpc = sql.slice(submitStart, sql.indexOf('revoke all on function public.submit_billing_payment', submitStart))
  const approvalStart = sql.indexOf('create or replace function public.review_billing_payment')
  const approvalEnd = sql.indexOf('create or replace function public.update_billing_offer_config', approvalStart)
  const approvalRpc = sql.slice(approvalStart, approvalEnd)

  assert.match(submitRpc, /p_plan_tier is distinct from shop\.account_type/i)
  assert.match(submitRpc, /where cohort_type = shop\.billing_cohort/i)
  assert.match(approvalRpc, /payment\.cohort_type is distinct from shop\.billing_cohort/i)
  assert.match(approvalRpc, /payment\.term_amount is distinct from price\.quoted_amount/i)
  assert.match(approvalRpc, /make_interval\(months => payment\.billing_term_months::integer\)/i)
  assert.doesNotMatch(submitRpc, /founding_slots_claimed\s*</i)
  assert.doesNotMatch(approvalRpc, /founding_slots_claimed\s*</i)
})

test('new registration trigger enforces a locked per-plan cap and backfills existing allocations', async () => {
  const sql = await readFile(perPlanEnforcementMigrationUrl, 'utf8')
  const registrationStart = sql.indexOf('create or replace function public.initialize_shop_billing_fields')
  const registrationEnd = sql.indexOf('create or replace function public.get_public_billing_offers', registrationStart)
  const registrationTrigger = sql.slice(registrationStart, registrationEnd)

  assert.match(sql, /claimed_count integer not null default 0 check \(claimed_count between 0 and 10\)/i)
  assert.match(sql, /group by account_type\s+having count\(\*\) > 10/i)
  assert.match(sql, /insert into public\.founding_offer_claims[\s\S]*?from public\.shops shop[\s\S]*?on conflict \(organization_id, plan_tier\)/i)
  assert.match(registrationTrigger, /where slots\.plan_tier = next_type\s+for update/i)
  assert.match(registrationTrigger, /where plan_tier = next_type\s+and claimed_count < 10/i)
  assert.match(registrationTrigger, /if claimed < 10 then[\s\S]*?new\.billing_cohort := 'founding'[\s\S]*?else[\s\S]*?new\.billing_cohort := 'standard'/i)
  assert.doesNotMatch(registrationTrigger, /if\s+config\.founding_slots_claimed\s*</i)
  assert.doesNotMatch(registrationTrigger, /claimed_count\s*=\s*claimed_count\s*-\s*1/i)
  assert.match(sql, /founding_slots_by_plan/)
  assert.match(sql, /founding_slots_remaining_by_plan/)
})

test('trial and active billing status render different subscription actions', () => {
  const trial = getBillingPresentation({ effective_status: 'trial', days_remaining: 3 })
  const active = getBillingPresentation({
    effective_status: 'active',
    current_period_end: '2027-06-30T12:30:00.000Z',
  }, 2745)

  assert.equal(trial.statusLabel, '10-Day Trial (3 days left)')
  assert.equal(trial.showPaymentAction, true)
  assert.equal(trial.showTrialReminder, false)
  assert.match(active.statusLabel, /Active until 30 Jun 2027 · Paid ₹2,745/)
  assert.equal(active.showPaymentAction, false)
})

test('renewal gap begins the day after expiry and catch-up uses daily pro-rata', () => {
  const expiredAt = '2026-12-21T18:00:00.000Z'
  assert.equal(getRenewalGapDays(expiredAt, new Date('2026-12-21T17:00:00.000Z')), 0)
  assert.equal(getRenewalGapDays(expiredAt, new Date('2026-12-22T00:00:00.000Z')), 1)
  assert.equal(getRenewalGapDays(expiredAt, new Date('2026-12-25T10:00:00.000Z')), 4)
  assert.equal(getRenewalCatchupAmount(499, 4), 67)
  assert.equal(getRenewalCatchupAmount(0, 7), 0)
})

test('renewal preview combines catch-up and term price and starts a fresh term after expiry', async () => {
  const [sql, ownerBilling] = await Promise.all([
    readFile(lockedRenewalMigrationUrl, 'utf8'),
    readFile(ownerBillingUrl, 'utf8'),
  ])
  const quoteStart = sql.indexOf('create or replace function public.get_shop_renewal_quote')
  const quoteEnd = sql.indexOf('create or replace function public.submit_billing_payment', quoteStart)
  const quoteFunction = sql.slice(quoteStart, quoteEnd)
  const expiredAt = '2026-12-21T18:00:00.000Z'
  const now = new Date('2026-12-25T10:00:00.000Z')
  const gapDays = getRenewalGapDays(expiredAt, now)
  const catchupAmount = getRenewalCatchupAmount(499, gapDays)
  const termAmount = 2745

  assert.equal(gapDays, 4)
  assert.equal(catchupAmount + termAmount, 2812)
  assert.equal(getApprovedPeriodEnd(null, now, 6), '2027-06-25T10:00:00.000Z')
  assert.match(quoteFunction, /when v_expired_at is not null then statement_timestamp\(\)/i)
  assert.match(quoteFunction, /'combined_total',\s*v_price\.quoted_amount \+ v_catchup_amount/i)
  assert.match(quoteFunction, /'valid_until',\s*v_valid_until/i)
  assert.match(ownerBilling, /label=\{`Missed-period charge/)
  assert.match(ownerBilling, /-month subscription charge/)
  assert.match(ownerBilling, /label="Total to pay now"/)
  assert.match(ownerBilling, /label="Plan valid until \(estimated\)"/)
  assert.match(ownerBilling, /Founding rate · locked to this workspace/)
  assert.match(ownerBilling, /Total to pay now = subscription charge/)
  assert.match(ownerBilling, /You save .* compared to the regular price/)
})

test('renewal quote, expiry cron, plan lock, attendance exception, and QR panel are server enforced', async () => {
  const [sql, ownerBilling, workerAuth] = await Promise.all([
    readFile(lockedRenewalMigrationUrl, 'utf8'),
    readFile(ownerBillingUrl, 'utf8'),
    readFile(workerAuthUrl, 'utf8'),
  ])
  const [submitFunction, approvalFunction] = [
    sql.slice(sql.indexOf('create or replace function public.submit_billing_payment'), sql.indexOf('create or replace function public.review_billing_payment')),
    sql.slice(sql.indexOf('create or replace function public.review_billing_payment'), sql.indexOf('create or replace function public.expire_due_billing_subscriptions')),
  ]

  assert.match(sql, /plan_locked_at timestamptz/)
  assert.match(sql, /billing_cohort text not null/)
  assert.match(sql, /public\.billing_require_super_admin\(\)/)
  assert.match(sql, /\(v_now at time zone 'Asia\/Kolkata'\)::date\s*-\s*\(v_expired_at at time zone 'Asia\/Kolkata'\)::date/)
  assert.match(sql, /round\(\(v_monthly_price \/ 30\) \* v_overdue_days, 0\)/)
  assert.match(sql, /'overdue_days', v_overdue_days/)
  assert.match(sql, /'overdue_months', v_overdue_months/)
  assert.match(sql, /'combined_total', v_price\.quoted_amount \+ v_catchup_amount/)
  assert.match(sql, /'valid_until', v_valid_until/)
  assert.match(submitFunction, /p_plan_tier is distinct from shop\.account_type/)
  assert.match(submitFunction, /get_shop_renewal_quote/)
  assert.match(approvalFunction, /shop\.account_type/)
  assert.match(approvalFunction, /payment\.catchup_amount/)
  assert.match(approvalFunction, /greatest\(clock_timestamp\(\), coalesce\(shop\.current_period_end, clock_timestamp\(\)\)\)/)
  assert.match(sql, /trial_ends_at <= statement_timestamp\(\)[\s\S]*?set billing_status = 'expired',\s*plan_status = 'expired'/)
  assert.match(sql, /attendance_allowed', shop\.billing_status not in \('suspended', 'pending_delete'\)/)
  assert.match(sql, /create or replace function public\.expire_due_billing_subscriptions/)
  assert.match(sql, /tallygo_expire_billing_subscriptions/)
  assert.equal((workerAuth.match(/if \(!isWorkerAttendanceAllowed\(/g) || []).length, 4)
  assert.match(ownerBilling, /get_shop_renewal_quote/)
  assert.match(ownerBilling, /const quoteReady = renewalQuoteResult\?\.key === quoteRequestKey/)
  assert.match(ownerBilling, /const quoteLoading = mode === 'page' && Boolean\(shopId\) && !quoteReady/)
  assert.match(ownerBilling, /Scan &amp; Pay here/)
  assert.match(ownerBilling, /VITE_PAYMENT_QR_IMAGE_URL/)
  assert.match(ownerBilling, /const defaultQr = `\$\{import\.meta\.env\.BASE_URL\}payment-qr\.jpeg`/)
  assert.match(ownerBilling, /Payment QR will appear here when configured\./)
  assert.match(ownerBilling, /The billing database migrations are not deployed yet/)
  assert.ok(ownerBilling.indexOf('<PaymentInstructions instructions={instructions}') < ownerBilling.indexOf('{paymentFormOpen && canSubmit &&'))
  assert.match(ownerBilling, /Projected valid until/)
  assert.match(ownerBilling, /setPaymentDate\(getIndiaDate\(\)\); setPaymentFormOpen\(true\)/)
  assert.match(ownerBilling, /<DatePicker[\s\S]*?label="Payment date"[\s\S]*?max=\{getIndiaDate\(\)\}/)
  assert.doesNotMatch(ownerBilling, /type="date"/)
  const datePicker = await readFile(new URL('../src/components/ui/ProfessionalCalendar.jsx', import.meta.url), 'utf8')
  assert.match(datePicker, /label \? `\$\{label\}: \$\{dateLabel\(value\)\}`/)
  assert.match(datePicker, /const popoverHeight = popoverRef\.current\.scrollHeight/)
})

test('staging migrations are repeatable and worker access denies disabled or restricted workspaces', async () => {
  const [offersMigration, lifecycleMigration, workerAuth, viteConfig] = await Promise.all([
    readFile(new URL('../supabase/migrations/202612250001_per_plan_founding_slots.sql', import.meta.url), 'utf8'),
    readFile(lockedRenewalMigrationUrl, 'utf8'),
    readFile(workerAuthUrl, 'utf8'),
    readFile(new URL('../vite.config.js', import.meta.url), 'utf8'),
  ])

  assert.match(offersMigration, /create or replace function public\.get_public_billing_offers/i)
  assert.match(lifecycleMigration, /add column if not exists/i)
  assert.match(lifecycleMigration, /drop constraint if exists/i)
  assert.match(lifecycleMigration, /create or replace function public\.expire_due_billing_subscriptions/i)
  assert.match(lifecycleMigration, /for job_id in select jobid from cron\.job where jobname = 'tallygo_expire_billing_subscriptions'[\s\S]*?cron\.unschedule\(job_id\)[\s\S]*?cron\.schedule\(/i)
  assert.match(workerAuth, /if \(!worker \|\| !worker\.is_active\)/)
  assert.match(workerAuth, /!\['suspended', 'pending_delete'\]\.includes\(state\.billing_status \|\| state\.effective_status\)/)
  assert.match(viteConfig, /includeAssets: \[[^\]]*'payment-qr\.jpeg'/)
})

test('attendance recorded during expiry remains in the owner history after access returns', async () => {
  const [dashboard, workerAuth] = await Promise.all([
    readFile(ownerDashboardUrl, 'utf8'),
    readFile(workerAuthUrl, 'utf8'),
  ])

  assert.match(workerAuth, /if \(!isWorkerAttendanceAllowed\(attendanceBillingState\)\)/)
  assert.match(dashboard, /fetchAllRows\(\(\) => supabase\.from\('attendance'\)\.select\('\*'\)\.eq\('shop_id', ownerShop\.id\)\.lte\('att_date', monthEnd\)/)
  assert.match(dashboard, /setAttendance\(attendanceRows \|\| \[\]\)/)
})
