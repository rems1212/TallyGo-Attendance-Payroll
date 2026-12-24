import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getApprovedPeriodEnd,
  getBillingAccess,
  getFoundingSlotsRemaining,
} from '../src/utils/billing.js'

const migrationUrl = new URL('../supabase/migrations/202612230002_assisted_billing_lifecycle.sql', import.meta.url)
const selectablePlansMigrationUrl = new URL('../supabase/migrations/202612240001_selectable_billing_plans.sql', import.meta.url)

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
    '2027-01-19T00:00:00.000Z',
  )
  assert.equal(
    getApprovedPeriodEnd('2026-11-20T00:00:00.000Z', now),
    '2026-12-31T00:00:00.000Z',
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
