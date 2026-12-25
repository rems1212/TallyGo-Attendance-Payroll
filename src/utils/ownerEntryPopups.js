export const OWNER_PLAN_POPUP_HANDOFF_MS = 2000

export function getOwnerEntryPopup(state, {
  expiryReminderDismissed = false,
  trialWarningDismissed = false,
} = {}) {
  const billingStatus = state?.billing_status
  const effectiveStatus = state?.effective_status || billingStatus

  if (billingStatus === 'suspended' || effectiveStatus === 'suspended') return 'suspended'
  if (billingStatus === 'expired' || effectiveStatus === 'expired') return 'expired'
  if (billingStatus === 'pending_delete' || effectiveStatus === 'pending_delete') return null
  if (billingStatus === 'pending_verification' || effectiveStatus === 'pending_verification') return null

  const daysRemaining = Number(state?.days_remaining)
  const hasDaysRemaining = state?.days_remaining !== null &&
    state?.days_remaining !== undefined &&
    Number.isFinite(daysRemaining)
  if (effectiveStatus === 'active' && hasDaysRemaining && daysRemaining <= 3) {
    return expiryReminderDismissed ? null : 'expiry-reminder'
  }

  if (effectiveStatus === 'active') return null

  if (
    billingStatus === 'trial' &&
    effectiveStatus === 'trial' &&
    !state?.plan_activated_at &&
    !trialWarningDismissed
  ) {
    return 'trial-payment-reminder'
  }

  return null
}

export function resolveOwnerEntryPopup(state, {
  autoPopup = null,
  override,
  dashboardEntry = true,
  expiredDismissed = false,
} = {}) {
  const billingStatus = state?.billing_status
  const effectiveStatus = state?.effective_status || billingStatus

  if (billingStatus === 'suspended' || effectiveStatus === 'suspended') return 'suspended'
  if (billingStatus === 'expired' || effectiveStatus === 'expired') {
    return expiredDismissed ? null : 'expired'
  }
  if (billingStatus === 'pending_delete' || effectiveStatus === 'pending_delete') return null
  if (effectiveStatus === 'active' && Number(state?.days_remaining) > 3) return null
  if (override !== undefined) return override
  return dashboardEntry ? autoPopup : null
}

export function transitionOwnerEntryPopup(current, action) {
  if (current === 'founding-poster' && action === 'cancel') return 'founding-handoff'
  if (current === 'founding-poster' && action === 'dismiss') return null
  if (current === 'founding-handoff' && action === 'handoff-complete') return 'founding-plan'
  if (current === 'founding-plan' && ['cancel', 'select-plan', 'dismiss'].includes(action)) return null
  return current
}

export function scheduleOwnerEntryPlanPopup(onHandoff, timers = globalThis) {
  let pending = true
  const timeoutId = timers.setTimeout(() => {
    if (!pending) return
    pending = false
    onHandoff()
  }, OWNER_PLAN_POPUP_HANDOFF_MS)

  return () => {
    pending = false
    timers.clearTimeout(timeoutId)
  }
}

export function getExpiryReminderDismissalKey(shopId, date) {
  return `tallygo_owner_expiry_reminder_${shopId}_${date}`
}

export function getFoundingSequenceDismissalKey(shopId) {
  return `tallygo_owner_founding_sequence_dismissed_${shopId}`
}

export function getTrialWarningDismissalKey(shopId) {
  return `tallygo_owner_trial_warning_${shopId}`
}
