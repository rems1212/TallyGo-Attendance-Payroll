import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getExpiryReminderDismissalKey,
  getOwnerEntryPopup,
  getTrialWarningDismissalKey,
  OWNER_PLAN_POPUP_HANDOFF_MS,
  resolveOwnerEntryPopup,
  scheduleOwnerEntryPlanPopup,
  transitionOwnerEntryPopup,
} from '../src/utils/ownerEntryPopups.js'

const modalUrl = new URL('../src/features/auth/OwnerBillingEntryModal.jsx', import.meta.url)
const dashboardUrl = new URL('../src/features/auth/OwnerDashboard.jsx', import.meta.url)
const signupUrl = new URL('../src/features/auth/OwnerAuth.jsx', import.meta.url)
const signupBillingUrl = new URL('../src/features/auth/OwnerBilling.jsx', import.meta.url)
const authUrl = new URL('../src/auth/AuthContext.jsx', import.meta.url)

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

test('trial owners get a one-time locked-plan reminder and never get a plan re-pick popup', () => {
  assert.equal(getOwnerEntryPopup(trial), 'trial-payment-reminder')
  assert.equal(getOwnerEntryPopup(trial, { trialWarningDismissed: true }), null)
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 3 }), 'trial-payment-reminder')
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 3 }, { trialWarningDismissed: true }), null)
  assert.equal(getOwnerEntryPopup({
    ...trial,
    billing_status: 'active',
    effective_status: 'active',
    days_remaining: 2,
  }), 'expiry-reminder')
  assert.equal(getOwnerEntryPopup({
    ...trial,
    billing_status: 'pending_verification',
    effective_status: 'pending_verification',
  }), null)
})

test('expiry and suspension gates take priority over plan offers and reminders', () => {
  assert.equal(getOwnerEntryPopup({ ...trial, days_remaining: 1, billing_status: 'expired', effective_status: 'expired' }), 'expired')
  assert.equal(getOwnerEntryPopup({ ...trial, billing_status: 'suspended', effective_status: 'suspended' }), 'suspended')
  assert.equal(getOwnerEntryPopup({
    ...trial,
    billing_status: 'active',
    effective_status: 'active',
    plan_activated_at: '2026-12-01T00:00:00Z',
    days_remaining: 3,
    is_founding_offer_eligible: false,
  }), 'expiry-reminder')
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
  assert.equal(getOwnerEntryPopup(trial), 'trial-payment-reminder')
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
  assert.notEqual(getTrialWarningDismissalKey('shop-a'), getTrialWarningDismissalKey('shop-b'))
})

test('entry modals keep responsive scrollable sizing and accessible dialog semantics', async () => {
  const modal = await readFile(modalUrl, 'utf8')
  const dashboard = await readFile(dashboardUrl, 'utf8')
  const dismissHandlerStart = dashboard.indexOf('function dismissEntryPopup()')
  const dismissHandlerEnd = dashboard.indexOf('function continueToSubscription()', dismissHandlerStart)
  const dismissHandler = dashboard.slice(dismissHandlerStart, dismissHandlerEnd)

  assert.match(modal, /max-h-\[calc\(100dvh-1\.5rem\)\].*overflow-y-auto/)
  assert.match(modal, /sm:grid-cols-3/)
  assert.match(modal, /aria-modal="true"/)
  assert.match(modal, /event\.key === 'Escape'/)
  assert.match(modal, /Submit payment proof/)
  assert.match(modal, /mt-4 inline-flex min-h-9/)
  assert.match(modal, /Your plan/)
  assert.match(dashboard, /getOwnerEntryPopup\(billingState/)
  assert.match(dashboard, /dashboardEntry: tab === 'dashboard'/)
  assert.match(dismissHandler, /setDismissedTrialWarningKey\(trialWarningDismissalKey\)/)
  assert.match(dismissHandler, /setDismissedExpiryReminderKey\(reminderDismissalKey\)/)
})

test('signup opens a clean two-second plan popup with per-plan remaining slots', async () => {
  const signup = await readFile(signupUrl, 'utf8')
  const billing = await readFile(signupBillingUrl, 'utf8')

  assert.match(signup, /window\.setTimeout\(\(\) => setPlanModalOpen\(true\), 2000\)/)
  assert.doesNotMatch(signup, /Choose Your TallyGo Plan'\}/)
  assert.match(billing, /usePublicBillingOffers/)
  assert.match(billing, /isFoundingEligibleForPlan\(plan\)/)
  assert.match(billing, /getPublicPlanPrice\(plan\)/)
  assert.match(billing, /md:grid-cols-3/)
  assert.match(billing, /first 10 organizations per plan/i)
  assert.match(billing, /10 Days Free Trial/)
  assert.match(billing, /animate-spin/)
  assert.match(billing, /planSelected && plan\.account_type === selectedType/)
  assert.match(billing, /max-w-3xl/)
  assert.match(billing, /text-obsidian" onClick=\{onFreeTrial\}/)
})

test('owner sidebar name wraps inside a flexible header beside a fixed-width toggle', async () => {
  const dashboard = await readFile(dashboardUrl, 'utf8')
  const headerStart = dashboard.indexOf('relative mb-4 flex min-h-14')
  const header = dashboard.slice(headerStart, dashboard.indexOf('<div className="relative">', headerStart))

  assert.match(header, /min-w-0 flex-1/)
  assert.match(header, /line-clamp-2 break-words/)
  assert.match(header, /gap-2/)
  assert.match(header, /h-9 w-9 shrink-0/)
  assert.match(header, /sidebarCollapsed \? 'lg:hidden' : ''/)
  assert.match(header, /mobile-sidebar-close owner-sidebar-close relative ml-auto/)
  assert.match(dashboard, /<OwnerBilling\s+key=\{openPaymentFormRequest\}/)
})

test('paid signup plan locks business type while free trial leaves it selectable', async () => {
  const signup = await readFile(signupUrl, 'utf8')
  const auth = await readFile(authUrl, 'utf8')

  assert.match(signup, /disabled=\{paidPlanSelected\}/)
  assert.match(signup, /setPaidPlanSelected\(true\)/)
  assert.match(signup, /setPaidPlanSelected\(false\)/)
  assert.match(auth, /The selected plan and business type must match/)
})
