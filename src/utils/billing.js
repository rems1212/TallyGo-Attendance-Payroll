const DAY_MS = 24 * 60 * 60 * 1000

function timestamp(value) {
  const parsed = value ? new Date(value).getTime() : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

export function getBillingAccess(shop, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
  const trialEnd = timestamp(shop?.trial_ends_at)
  const periodEnd = timestamp(shop?.current_period_end)
  const activated = Boolean(shop?.plan_activated_at)
  const status = shop?.billing_status
  let effectiveStatus = 'expired'
  let expiry = null

  if (status === 'suspended') {
    effectiveStatus = 'suspended'
  } else if (status === 'pending_delete') {
    effectiveStatus = 'pending_delete'
  } else if (status === 'pending_verification') {
    if (activated && periodEnd !== null && nowMs <= periodEnd) {
      effectiveStatus = 'active'
      expiry = periodEnd
    } else if (!activated && trialEnd !== null && nowMs <= trialEnd) {
      effectiveStatus = 'trial'
      expiry = trialEnd
    } else {
      effectiveStatus = 'pending_verification'
    }
  } else if (status === 'trial' && trialEnd !== null && nowMs <= trialEnd) {
    effectiveStatus = 'trial'
    expiry = trialEnd
  } else if (status === 'active' && periodEnd !== null && nowMs <= periodEnd) {
    effectiveStatus = 'active'
    expiry = periodEnd
  }

  const daysRemaining = expiry === null
    ? null
    : Math.max(0, Math.ceil((expiry - nowMs) / DAY_MS))
  const operationalAllowed = effectiveStatus === 'trial' || effectiveStatus === 'active'
  const offerCardsVisible = !activated && status !== 'suspended' && status !== 'pending_delete'

  return {
    effectiveStatus,
    daysRemaining,
    expiringSoon: operationalAllowed && daysRemaining !== null && daysRemaining <= 3,
    operationalAllowed,
    billingOnly: effectiveStatus === 'expired' || effectiveStatus === 'pending_verification',
    blocked: effectiveStatus === 'suspended' || effectiveStatus === 'pending_delete',
    offerCardsVisible,
    foundingOfferEligible: offerCardsVisible &&
      shop?.is_founding_offer_eligible === true &&
      Number(shop?.founding_slots_remaining) > 0,
    reason: status === 'suspended'
      ? shop?.suspended_reason || ''
      : status === 'pending_delete'
        ? 'Permanent deletion is pending.'
        : '',
  }
}

export function getFoundingSlotsRemaining(total, claimed) {
  return Math.max(0, Number(total || 0) - Number(claimed || 0))
}

export function getApprovedPeriodEnd(currentPeriodEnd, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
  const existingEnd = timestamp(currentPeriodEnd)
  return new Date(Math.max(nowMs, existingEnd ?? 0) + 30 * DAY_MS).toISOString()
}
