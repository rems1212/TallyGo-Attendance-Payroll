import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getBillingPlanQuote,
  getBillingPresentation,
  getApprovedPeriodEnd,
  getBillingAccess,
  getFoundingSlotsRemaining,
  getInitialBillingPlanTier,
} from '../src/utils/billing.js'

const migrationUrl = new URL('../supabase/migrations/202612230002_assisted_billing_lifecycle.sql', import.meta.url)
const selectablePlansMigrationUrl = new URL('../supabase/migrations/202612240001_selectable_billing_plans.sql', import.meta.url)
const billingTermsMigrationUrl = new URL('../supabase/migrations/202612240002_billing_terms_and_server_pricing.sql', import.meta.url)
const ownerBillingUrl = new URL('../src/features/auth/OwnerBilling.jsx', import.meta.url)
const ownerDashboardUrl = new URL('../src/features/auth/OwnerDashboard.jsx', import.meta.url)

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

  assert.equal(getBillingAccess(trial).offerCardsVisible, true)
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

test('subscription plan defaults to the current tier and honors an explicit valid choice', async () => {
  const offers = [{ account_type: 'shop' }, { account_type: 'showroom' }, { account_type: 'factory' }]
  const [ownerBilling, ownerDashboard] = await Promise.all([
    readFile(ownerBillingUrl, 'utf8'),
    readFile(ownerDashboardUrl, 'utf8'),
  ])

  assert.equal(getInitialBillingPlanTier('showroom', null, offers), 'showroom')
  assert.equal(getInitialBillingPlanTier('showroom', 'factory', offers), 'factory')
  assert.equal(getInitialBillingPlanTier('showroom', 'legacy', offers), 'showroom')
  assert.match(ownerBilling, /getInitialBillingPlanTier\(state\.account_type, preferredPlanTier, state\.offers\)/)
  assert.match(ownerDashboard, /const \[preferredPlanTier, setPreferredPlanTier\] = useState\(null\)/)
  assert.match(ownerDashboard, /setPreferredPlanTier\(planTier\)/)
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
  assert.match(ownerBilling, /getBillingPlanQuote\(state\.offers, cohortType, plan\.account_type, billingTerm\)/)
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

test('server locks founding claims at ten and validates approval quotes before activation', async () => {
  const sql = await readFile(billingTermsMigrationUrl, 'utf8')
  const submitRpc = sql.slice(sql.indexOf('create function public.submit_billing_payment'), sql.indexOf('drop function if exists public.list_super_admin_payment_queue'))
  const approvalStart = sql.indexOf('create or replace function public.review_billing_payment')
  const approvalEnd = sql.indexOf('create or replace function public.update_billing_offer_config', approvalStart)
  const approvalRpc = sql.slice(approvalStart, approvalEnd)

  assert.match(submitRpc, /config\.founding_slots_claimed < 10/i)
  assert.match(approvalRpc, /from public\.billing_offer_config where singleton for update/i)
  assert.match(approvalRpc, /founding_slots_claimed >= 10/i)
  assert.match(approvalRpc, /where singleton and founding_slots_claimed < 10/i)
  assert.match(approvalRpc, /payment\.quoted_amount is distinct from price\.quoted_amount/i)
  assert.match(approvalRpc, /make_interval\(months => payment\.billing_term_months::integer\)/i)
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
  assert.equal(active.showTrialReminder, false)
})
