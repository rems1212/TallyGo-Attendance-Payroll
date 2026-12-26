const DAY_MS = 24 * 60 * 60 * 1000

function timestamp(value) {
  const parsed = value ? new Date(value).getTime() : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

function indiaCalendarDay(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date).map(({ type, value: part }) => [type, part]))
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day))
}

export function getRenewalGapDays(expiredAt, now = new Date()) {
  const expiredDay = indiaCalendarDay(expiredAt)
  const today = indiaCalendarDay(now)
  if (expiredDay === null || today === null) return 0
  return Math.max(0, Math.floor((today - expiredDay) / DAY_MS))
}

export function getRenewalCatchupAmount(monthlyPrice, overdueDays) {
  return Math.round((Number(monthlyPrice) / 30) * Math.max(0, Number(overdueDays) || 0))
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
  const offerCardsVisible = false

  return {
    effectiveStatus,
    daysRemaining,
    expiringSoon: operationalAllowed && daysRemaining !== null && daysRemaining <= 3,
    operationalAllowed,
    billingOnly: effectiveStatus === 'expired' || effectiveStatus === 'pending_verification',
    blocked: effectiveStatus === 'suspended' || effectiveStatus === 'pending_delete',
    offerCardsVisible,
    foundingOfferEligible: !activated &&
      status !== 'suspended' &&
      status !== 'pending_delete' &&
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

export function isFoundingEligibleForPlan(plan) {
  return plan?.is_founding_offer_eligible === true
    && Number.isFinite(Number(plan.founding_slots_remaining))
    && Number(plan.founding_slots_remaining) > 0
}

export function getPublicOfferCohort(plan) {
  return isFoundingEligibleForPlan(plan) ? 'founding' : 'standard'
}

export function getPublicPlanPrice(plan) {
  return getPublicOfferCohort(plan) === 'founding' ? plan?.founding_amount : plan?.mrp_amount
}

export function getApprovedPeriodEnd(currentPeriodEnd, now = new Date(), termMonths = 1) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
  const existingEnd = timestamp(currentPeriodEnd)
  const end = new Date(Math.max(nowMs, existingEnd ?? 0))
  const originalDay = end.getUTCDate()
  end.setUTCDate(1)
  end.setUTCMonth(end.getUTCMonth() + Number(termMonths))
  const lastDayOfMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()
  end.setUTCDate(Math.min(originalDay, lastDayOfMonth))
  return end.toISOString()
}

export function getBillingPlanQuote(offers, cohortType, planTier, termMonths) {
  const plan = Array.isArray(offers) ? offers.find((entry) => entry.account_type === planTier) : null
  const price = plan?.term_prices?.find((entry) => (
    entry.cohort_type === cohortType &&
    Number(entry.billing_term_months) === Number(termMonths)
  ))
  return price || null
}

export function getInitialBillingPlanTier(currentPlanTier, preferredPlanTier, offers) {
  const tiers = new Set((Array.isArray(offers) ? offers : []).map((plan) => plan.account_type))
  const isAvailable = (tier) => Boolean(tier) && (tiers.size === 0 || tiers.has(tier))

  if (isAvailable(preferredPlanTier)) return preferredPlanTier
  if (isAvailable(currentPlanTier)) return currentPlanTier
  return offers?.[0]?.account_type || 'shop'
}

export function getBillingPresentation(state, paidAmount) {
  if (state?.effective_status === 'active') {
    const activeUntil = state.current_period_end
      ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(state.current_period_end))
      : '—'
    const paid = Number(paidAmount) > 0
      ? ` · Paid ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(paidAmount))}`
      : ''
    return {
      statusLabel: `Active until ${activeUntil}${paid}`,
      showPaymentAction: false,
      showTrialReminder: false,
    }
  }
  if (state?.effective_status === 'trial') {
    return {
      statusLabel: `10-Day Trial (${state.days_remaining ?? 0} days left)`,
      showPaymentAction: true,
      showTrialReminder: false,
    }
  }
  if (state?.billing_status === 'pending_verification' || state?.effective_status === 'pending_verification') {
    return {
      statusLabel: 'Payment under review',
      showPaymentAction: true,
      showTrialReminder: false,
    }
  }
  return {
    statusLabel: state?.effective_status === 'suspended'
      ? 'Suspended'
      : state?.effective_status === 'pending_delete'
        ? 'Deletion pending'
        : 'Subscription expired',
    showPaymentAction: true,
    showTrialReminder: false,
  }
}
