import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getExpiryReminderDismissalKey,
  getFoundingSequenceDismissalKey,
  getOwnerEntryPopup,
  OWNER_PLAN_POPUP_HANDOFF_MS,
  resolveOwnerEntryPopup,
  scheduleOwnerEntryPlanPopup,
  transitionOwnerEntryPopup,
} from '../src/utils/ownerEntryPopups.js'

const modalUrl = new URL('../src/features/auth/OwnerBillingEntryModal.jsx', import.meta.url)
const dashboardUrl = new URL('../src/features/auth/OwnerDashboard.jsx', import.meta.url)

const trial = {
  billing_status: 'trial',
  effective_status: 'trial',
  days_remaining: 8,
  is_founding_offer_eligible: true,
  founding_slots_remaining: 4,
}

test('active paid plans with more than three days left never open entry popups', () => {
  const active = {
    ...trial,
    billing_status: 'active',
    effective_status: 'active',
    plan_activated_at: '2026-12-01T00:00:00Z',
    days_remaining: 4,
  }
  assert.equal(getOwnerEntryPopup(active), null)
  assert.equal(resolveOwnerEntryPopup(active, {
    autoPopup: 'expiry-reminder',
    override: 'founding-plan',
  }), null)
})

test('eligible trial owners see the poster unless a reminder or founding sequence was dismissed', () => {
  assert.equal(getOwnerEntryPopup(trial), 'founding-poster')
  assert.equal(getOwnerEntryPopup(trial, { foundingSequenceDismissed: true }), null)
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 3 }), 'expiry-reminder')
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 3 }, { expiryReminderDismissed: true }), null)
  assert.equal(getOwnerEntryPopup({
    ...trial,
    billing_status: 'active',
    effective_status: 'active',
    days_remaining: 2,
  }), 'expiry-reminder')
})

test('expiry and suspension gates take priority over plan offers and reminders', () => {
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 1, billing_status: 'expired', effective_status: 'expired' }), 'expired')
  assert.equal(getOwnerEntryPopup({ ...trial, billing_status: 'suspended', effective_status: 'suspended' }), 'suspended')
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 3, is_founding_offer_eligible: false }), 'expiry-reminder')
  assert.equal(resolveOwnerEntryPopup({ billing_status: 'expired', effective_status: 'expired' }), 'expired')
  assert.equal(resolveOwnerEntryPopup({ billing_status: 'suspended', effective_status: 'suspended' }), 'suspended')
})

test('poster cancel hands off to the plan popup after two seconds, then plan cancel closes it', () => {
  let scheduledCallback
  let scheduledDelay
  let clearedTimer
  const timerHarness = {
    setTimeout(callback, delay) {
      scheduledCallback = callback
      scheduledDelay = delay
      return 27
    },
    clearTimeout(id) {
      clearedTimer = id
    },
  }
  let popup = 'founding-poster'
  popup = transitionOwnerEntryPopup(popup, 'cancel')
  assert.equal(popup, 'founding-handoff')

  const cleanup = scheduleOwnerEntryPlanPopup(() => {
    popup = transitionOwnerEntryPopup(popup, 'handoff-complete')
  }, timerHarness)
  assert.equal(scheduledDelay, 2000)
  assert.equal(OWNER_PLAN_POPUP_HANDOFF_MS, 2000)
  scheduledCallback()
  assert.equal(popup, 'founding-plan')
  popup = transitionOwnerEntryPopup(popup, 'dismiss')
  assert.equal(popup, null)
  assert.equal(getOwnerEntryPopup(trial, { foundingSequenceDismissed: true }), null)
  cleanup()
  assert.equal(clearedTimer, 27)
})

test('handoff cleanup prevents a delayed plan popup after unmount', () => {
  let scheduledCallback
  let popup = 'founding-handoff'
  const timerHarness = {
    setTimeout(callback) {
      scheduledCallback = callback
      return 8
    },
    clearTimeout() {},
  }
  const cleanup = scheduleOwnerEntryPlanPopup(() => {
    popup = transitionOwnerEntryPopup(popup, 'handoff-complete')
  }, timerHarness)

  cleanup()
  scheduledCallback()
  assert.equal(popup, 'founding-handoff')
})

test('reminder dismissal is scoped to an owner and day, founding dismissal to the session owner', () => {
  assert.notEqual(getExpiryReminderDismissalKey('shop-a', '2026-12-24'), getExpiryReminderDismissalKey('shop-a', '2026-12-25'))
  assert.notEqual(getExpiryReminderDismissalKey('shop-a', '2026-12-24'), getExpiryReminderDismissalKey('shop-b', '2026-12-24'))
  assert.notEqual(getFoundingSequenceDismissalKey('shop-a'), getFoundingSequenceDismissalKey('shop-b'))
})

test('entry modals keep responsive scrollable sizing and accessible dialog semantics', async () => {
  const modal = await readFile(modalUrl, 'utf8')
  const dashboard = await readFile(dashboardUrl, 'utf8')

  assert.match(modal, /max-h-\[calc\(100dvh-1\.5rem\)\].*overflow-y-auto/)
  assert.match(modal, /sm:grid-cols-3/)
  assert.match(modal, /aria-modal="true"/)
  assert.match(modal, /event\.key === 'Escape'/)
  assert.match(modal, /Submit payment proof/)
  assert.match(modal, /mt-4 inline-flex min-h-9/)
  assert.match(modal, /Your plan/)
  assert.match(dashboard, /return scheduleOwnerEntryPlanPopup/)
})
