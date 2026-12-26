import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  filterBillingAuditEntries,
  getBillingSetupStatus,
  hasBillingConfigChanges,
} from '../src/utils/superAdminBilling.js'

const billingComponentUrl = new URL('../src/features/auth/SuperAdminBilling.jsx', import.meta.url)

test('billing setup readiness requires both public contact and manual payment instructions', () => {
  assert.deepEqual(getBillingSetupStatus({ support_contact: '', payment_instructions: '' }), {
    ready: false,
    supportContactConfigured: false,
    paymentInstructionsConfigured: false,
    missing: ['support contact', 'payment instructions'],
  })
  assert.equal(getBillingSetupStatus({
    support_contact: 'support@example.test',
    payment_instructions: 'UPI instructions',
  }).ready, true)
  assert.equal(getBillingSetupStatus({
    support_contact: '   ',
    payment_instructions: '\n',
  }).ready, false)
})

test('billing settings identify unsaved edits without treating unchanged values as dirty', () => {
  const saved = { support_contact: 'help@example.test', payment_instructions: 'UPI details' }
  assert.equal(hasBillingConfigChanges(saved, saved), false)
  assert.equal(hasBillingConfigChanges({ ...saved, support_contact: 'new@example.test' }, saved), true)
  assert.equal(hasBillingConfigChanges({ ...saved, payment_instructions: '' }, saved), true)
})

test('billing audit search and event filters restrict the loaded records', () => {
  const entries = [
    { action: 'payment_approved', organization_name: 'North Tailors', actor_user_id: 'admin-a', metadata: { billing_term_months: 6 } },
    { action: 'workspace_suspended', organization_name: 'City Foods', actor_user_id: 'admin-b', metadata: { reason: 'policy review' } },
    { action: 'billing_fields_backfilled', organization_name: null, actor_user_id: 'admin-a', metadata: {} },
  ]

  assert.deepEqual(filterBillingAuditEntries(entries, 'north', 'payments'), [entries[0]])
  assert.deepEqual(filterBillingAuditEntries(entries, 'policy', 'lifecycle'), [entries[1]])
  assert.deepEqual(filterBillingAuditEntries(entries, '', 'configuration'), [entries[2]])
  assert.deepEqual(filterBillingAuditEntries(entries, 'missing', 'all'), [])
})

test('Super Admin billing explains manual UTR terms and confirms deletion cleanup', async () => {
  const source = await readFile(billingComponentUrl, 'utf8')

  assert.match(source, /No payment gateway is connected/)
  assert.match(source, /submitted 1, 6, or 12-month term/)
  assert.match(source, /usePublicBillingOffers/)
  assert.match(source, /openFoundingPlans/)
  assert.match(source, /isFoundingEligibleForPlan\(plan\)/)
  assert.match(source, /Founding currently available:/)
  assert.match(source, /Current price:/)
  assert.doesNotMatch(source, /remainingSlots/)
  assert.doesNotMatch(source, /fixed 30-day extension/)
  assert.match(source, /type: 'delete-final'[\s\S]*job\.organization_id/)
  assert.match(source, /Type the exact organization name/)
})
