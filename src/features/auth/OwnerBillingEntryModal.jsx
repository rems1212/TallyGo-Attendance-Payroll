import { useEffect } from 'react'
import Icon from '../../components/ui/Icon'
import {
  getBillingPlanQuote,
  getPublicOfferCohort,
  isFoundingEligibleForPlan,
} from '../../utils/billing'

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)
}

function ModalShell({ children, onClose, dismissible = true, width = 'max-w-xl' }) {
  useEffect(() => {
    if (!dismissible || !onClose) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [dismissible, onClose])

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center overflow-y-auto bg-obsidian/55 p-3 backdrop-blur-sm sm:p-5"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      role="presentation"
    >
      {dismissible && onClose && (
        <button
          type="button"
          className="absolute inset-0 cursor-default"
          aria-label="Close subscription notice"
          onClick={onClose}
        />
      )}
      <section
        className={`relative my-auto max-h-[calc(100dvh-1.5rem)] w-full ${width} overflow-y-auto overscroll-contain rounded-card border border-slate-200 bg-white shadow-2xl sm:max-h-[calc(100dvh-2.5rem)]`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="owner-entry-modal-title"
      >
        {children}
      </section>
    </div>
  )
}

function ModalHeading({ eyebrow, title, description, onClose }) {
  return (
    <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-6 sm:py-5">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cobalt">{eyebrow}</p>}
        <h2 id="owner-entry-modal-title" className="mt-1 break-words font-heading text-xl font-bold text-obsidian sm:text-2xl">{title}</h2>
        {description && <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>}
      </div>
      {onClose && (
        <button
          type="button"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-control border border-slate-200 text-slate-600 transition hover:bg-slate-50 hover:text-obsidian focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
          onClick={onClose}
          aria-label="Cancel"
          title="Cancel"
        >
          <Icon name="close" size={19} />
        </button>
      )}
    </header>
  )
}

function EntryActions({ onCancel, onContinue, continueLabel }) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
      {onCancel && <button type="button" className="btn-secondary min-h-11 w-full px-5 sm:w-auto" onClick={onCancel}>Cancel</button>}
      {onContinue && <button type="button" className="btn-primary min-h-11 w-full px-5 sm:w-auto" onClick={onContinue}>{continueLabel}</button>}
    </div>
  )
}

export default function OwnerBillingEntryModal({
  type,
  state,
  onClose,
  onContinue,
  onPosterCancel,
  onChoosePlan,
}) {
  if (!type || type === 'founding-handoff') return null

  const supportContact = state?.support_contact || 'TallyGo support contact is not configured yet.'
  const plans = state?.offers || []
  const cohort = state?.billing_cohort === 'founding' || state?.is_founding_offer === true
    ? 'founding'
    : 'standard'
  if (type === 'suspended') {
    return (
      <ModalShell dismissible={false} width="max-w-lg">
        <div className="p-5 sm:p-7">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-red-50 text-red-700">
            <Icon name="shield" size={23} />
          </span>
          <h2 id="owner-entry-modal-title" className="mt-4 font-heading text-xl font-bold text-obsidian">Workspace suspended</h2>
          <p className="mt-2 break-words text-sm leading-6 text-slate-700">{state?.reason || 'Workspace access is currently restricted.'}</p>
          <p className="mt-4 rounded-control border border-red-100 bg-red-50 p-3 text-sm text-red-900">
            Contact support: <span className="font-bold break-words">{supportContact}</span>
          </p>
        </div>
      </ModalShell>
    )
  }

  if (type === 'expired') {
    return (
      <ModalShell onClose={onClose} width="max-w-lg">
        <ModalHeading
          eyebrow="Workspace access"
          title="Your subscription has expired"
          description="Renew your locked plan. Owner workspace access returns after Super Admin approves your payment; worker attendance continues during the gap."
          onClose={onClose}
        />
        <div className="px-4 py-4 sm:px-6">
          <p className="text-sm leading-6 text-slate-600">Your catch-up amount, selected renewal term, combined total, and projected valid-until date are calculated on the Subscription page.</p>
          <p className="mt-3 text-xs text-slate-500">Support: {supportContact}</p>
        </div>
        <EntryActions onCancel={onClose} onContinue={onContinue} continueLabel="Renew" />
      </ModalShell>
    )
  }

  if (type === 'expiry-reminder') {
    const trial = state?.effective_status === 'trial'
    const daysRemaining = Number(state?.days_remaining) || 0
    return (
      <ModalShell onClose={onClose} width="max-w-lg">
        <ModalHeading
          eyebrow={trial ? '10-day free trial' : 'Subscription renewal'}
          title={trial ? 'Your free trial is ending soon' : 'Your plan is ending soon'}
          description={`${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} remaining${Number(state?.monthly_amount) > 0 ? ` · Monthly amount ${formatCurrency(state.monthly_amount)}` : ''}.`}
          onClose={onClose}
        />
        <div className="px-4 py-4 sm:px-6">
          <p className="text-sm leading-6 text-slate-600">Review your server-priced plan and submit a UTR when you are ready. No payment gateway is used.</p>
          <p className="mt-3 text-xs text-slate-500">Support: {supportContact}</p>
        </div>
        <EntryActions onCancel={onClose} onContinue={onContinue} continueLabel="View subscription" />
      </ModalShell>
    )
  }

  if (type === 'trial-payment-reminder') {
    const daysRemaining = Number(state?.days_remaining) || 0
    return (
      <ModalShell onClose={onClose} width="max-w-lg">
        <ModalHeading
          eyebrow="10-day free trial"
          title="Choose a plan and complete payment"
          description={`${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} remaining · Your workspace stays on trial until your plan payment is approved.`}
          onClose={onClose}
        />
        <div className="px-4 py-4 sm:px-6">
          <p className="text-sm leading-6 text-slate-600">Open your Subscription workspace to review the plan shown for this account, choose a billing period, and submit your payment UTR.</p>
          <p className="mt-3 text-xs text-slate-500">Payment is required only after you choose a paid plan. Your free trial remains active during the trial period.</p>
          <p className="mt-3 text-xs text-slate-500">Support: {supportContact}</p>
        </div>
        <EntryActions onCancel={onClose} onContinue={onContinue} continueLabel="View plan & pay" />
      </ModalShell>
    )
  }

  if (type === 'founding-poster') {
    const availablePlans = plans.filter(isFoundingEligibleForPlan)
    if (availablePlans.length === 0) return null
    return (
      <ModalShell onClose={onClose} width="max-w-2xl">
        <ModalHeading
          eyebrow="Limited per-plan offer"
          title="First 10 Organizations Per Plan"
          description="Founding prices are assigned at organization registration and are confirmed by the server."
          onClose={onClose}
        />
        <div className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <div className="min-w-0">
              <p className="font-bold text-amber-950">Founding offer · first 10 organizations per plan</p>
              <p className="mt-1 text-sm text-amber-900">A plan switches to Standard pricing when its 10 allocations are claimed.</p>
            </div>
            <span className="shrink-0 rounded-full bg-white px-3 py-2 text-sm font-bold text-amber-950 shadow-sm">
              {availablePlans.length} plan{availablePlans.length === 1 ? '' : 's'} still open
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {plans.map((plan) => {
              const foundingEligible = isFoundingEligibleForPlan(plan)
              return (
                <div key={plan.account_type} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
                  <h3 className="font-heading text-base font-bold capitalize text-obsidian">{plan.account_type}</h3>
                  <p className="mt-1 text-xs text-slate-500">{plan.worker_band} workers</p>
                  <span className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${foundingEligible ? 'bg-blue-50 text-blue-800' : 'bg-slate-100 text-slate-600'}`}>
                    {foundingEligible ? `${plan.founding_slots_remaining} Founding slots left` : 'Standard price · offer closed'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
        <EntryActions onCancel={onPosterCancel} continueLabel="Cancel" />
      </ModalShell>
    )
  }

  if (type === 'founding-plan') {
    return (
      <ModalShell onClose={onClose} width="max-w-4xl">
        <ModalHeading
          eyebrow={cohort === 'founding' ? 'Founding rate locked to this organization' : 'Server-priced subscription'}
          title="Choose Your TallyGo Plan"
          description="Select a plan to continue to the inline Subscription workspace, where you can choose a billing period and submit your UTR."
          onClose={onClose}
        />
        <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-6">
          {plans.map((plan) => {
            const isCurrentPlan = plan.account_type === state.account_type
            const planCohort = isCurrentPlan && cohort === 'founding'
              ? 'founding'
              : getPublicOfferCohort(plan)
            const quote = getBillingPlanQuote(plans, planCohort, plan.account_type, 1)
            return (
              <button
                type="button"
                key={plan.account_type}
                className={`group flex min-w-0 min-h-48 flex-col rounded-2xl border p-4 text-left transition hover:border-cobalt hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt sm:p-5 ${
                  isCurrentPlan ? 'border-cobalt bg-blue-50/40' : 'border-slate-200 bg-white'
                }`}
                onClick={() => onChoosePlan?.(plan.account_type)}
              >
                <span className="flex w-full items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-900">
                      {planCohort === 'founding' ? 'Founding rate' : 'Standard rate'}
                    </span>
                    <span className="block font-heading text-lg font-bold capitalize text-obsidian">{plan.account_type}</span>
                    <span className="mt-1 block text-xs text-slate-500">{plan.worker_band} workers</span>
                  </span>
                  {isCurrentPlan
                    ? <span className="shrink-0 rounded-full bg-cobalt px-2.5 py-1 text-[10px] font-bold uppercase text-white">Your plan</span>
                    : <Icon name="next" size={18} className="shrink-0 text-cobalt" />}
                </span>
                <span className="mt-auto pt-4">
                  {quote?.discount_amount > 0 && <span className="block text-sm text-slate-400 line-through">{formatCurrency(quote.base_amount)}</span>}
                  <span className="block font-heading text-2xl font-bold tabular-nums text-obsidian">{quote ? formatCurrency(quote.quoted_amount) : '—'}</span>
                  <span className="mt-1 block text-xs text-slate-500">1 month · {planCohort === 'founding' ? 'Founding rate' : 'Standard rate'}</span>
                </span>
                <span className="mt-4 inline-flex min-h-9 w-full items-center justify-between gap-2 rounded-control bg-obsidian px-3 text-xs font-bold text-white transition-colors group-hover:bg-cobalt">
                  Submit payment proof
                  <Icon name="next" size={16} className="shrink-0" />
                </span>
              </button>
            )
          })}
        </div>
        <EntryActions onCancel={onClose} />
      </ModalShell>
    )
  }

  return null
}
