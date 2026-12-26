import { useCallback, useEffect, useState } from 'react'
import { getIndiaDate } from '../../utils/date'
import { getBillingPresentation } from '../../utils/billing'
import { DatePicker } from '../../components/ui/ProfessionalCalendar'
import ListPagination from '../../components/ui/ListPagination'
import SelectField from '../../components/ui/SelectField'
import ErrorSupportCard from '../../components/support/ErrorSupportCard'
import SupportHubTrigger from '../../components/support/SupportHubTrigger'
import { supabase } from '../../lib/supabase'

const paymentHistoryPageSize = 8

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date)
    : '—'
}

function StatusPill({ state, paidAmount }) {
  const { statusLabel } = getBillingPresentation(state, paidAmount)
  const color = state.effective_status === 'suspended' || state.effective_status === 'pending_delete'
    ? 'border-red-200 bg-red-50 text-red-800'
    : state.effective_status === 'expired' || state.billing_status === 'pending_verification'
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : state.effective_status === 'active'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : 'border-blue-200 bg-blue-50 text-blue-800'

  return <span className={`inline-flex min-h-8 max-w-full items-center rounded-full border px-3 py-1 text-xs font-bold ${color}`}>{statusLabel}</span>
}

export function SubscriptionOffers({ catalog, selectedType }) {
  if (!catalog?.plans?.length) return null
  const remaining = Number(catalog.founding_slots_remaining) || 0

  return (
    <section className="rounded-card border border-blue-100 bg-white p-4 shadow-card sm:p-5" aria-label="Monthly subscription plans">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-obsidian">Choose your TallyGo plan</h2>
          <p className="mt-1 text-sm text-slate-600">Every new workspace starts with a 10-day free trial. No payment gateway is used.</p>
        </div>
        {remaining > 0 && (
          <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900">
            First 10 onboardings / subscriptions only · {remaining} {remaining === 1 ? 'slot' : 'slots'} remaining
          </span>
        )}
      </div>
      <div className="grid items-stretch gap-3 md:grid-cols-3">
        {catalog.plans.map((plan) => {
          const selected = plan.account_type === selectedType
          return (
            <article
              className={`flex min-h-40 flex-col rounded-2xl border p-4 ${selected ? 'border-blue-300 bg-blue-50/60 ring-2 ring-blue-100' : 'border-slate-200 bg-white'}`}
              key={plan.account_type}
            >
              <div className="flex min-h-11 items-start justify-between gap-2">
                <div>
                  <h3 className="font-heading font-bold capitalize text-obsidian">{plan.account_type}</h3>
                  <p className="mt-1 text-xs text-slate-500">{plan.worker_band} workers</p>
                </div>
                {selected && <span className="shrink-0 rounded-full bg-cobalt px-2.5 py-1 text-[10px] font-bold text-white">Selected</span>}
              </div>
              <div className="mt-auto pt-4">
                <div className="flex min-h-6 items-baseline gap-2">
                  {remaining > 0 && <span className="text-sm text-slate-400 line-through">{formatCurrency(plan.mrp_amount)}</span>}
                  <span className="font-heading text-2xl font-bold tabular-nums text-obsidian">
                    {formatCurrency(remaining > 0 ? plan.founding_amount : plan.mrp_amount)}
                  </span>
                </div>
                <span className="mt-1 block text-xs text-slate-500">per month · 1-month trial included</span>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

export function SignupSubscriptionOffers({ selectedType }) {
  const [catalog, setCatalog] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    supabase.rpc('get_public_billing_offers')
      .then(({ data, error: loadError }) => {
        if (loadError) throw loadError
        if (!active) return
        setCatalog(data)
      })
      .catch((loadError) => {
        if (active) setError(loadError?.message || 'Subscription plans are temporarily unavailable.')
      })
    return () => { active = false }
  }, [])

  return (
    <div className="mb-5">
      {catalog
        ? <SubscriptionOffers catalog={catalog} selectedType={selectedType} />
        : error
          ? <p className="rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">{error}</p>
          : <p className="text-center text-xs text-slate-500">Loading current plan prices…</p>}
    </div>
  )
}

export function SignupPlanSelectionModal({ open, selectedType, planSelected, onClose, onChoose, onFreeTrial }) {
  const [catalog, setCatalog] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return undefined
    let active = true
    supabase.rpc('get_public_billing_offers')
      .then(({ data, error: loadError }) => {
        if (loadError) throw loadError
        if (active) setCatalog(data)
      })
      .catch((loadError) => {
        if (active) setError(loadError?.message || 'Subscription plans are temporarily unavailable.')
      })
    return () => { active = false }
  }, [open])

  if (!open) return null
  const remaining = Number(catalog?.founding_slots_remaining) || 0
  const claimedByPlan = catalog?.founding_slots_by_plan || {}

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-obsidian/55 p-3 backdrop-blur-sm sm:p-5" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close plan selection" onClick={onClose} />
      <section
        className="relative my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl overflow-y-auto rounded-card border border-slate-200 bg-white shadow-2xl sm:max-h-[calc(100dvh-2.5rem)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="signup-plan-title"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cobalt">Workspace subscription</p>
            <h2 id="signup-plan-title" className="mt-1 font-heading text-xl font-bold text-obsidian sm:text-2xl">Choose Your TallyGo Plan</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">Select a plan for your workshop or start with a 10-day free trial.</p>
          </div>
          <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-200 text-lg font-medium text-slate-600 transition hover:bg-slate-50 hover:text-obsidian" onClick={onClose} aria-label="Close plan selection">×</button>
        </header>

        <div className="p-3.5 sm:p-5">
          {remaining > 0 && (
            <div className="mb-4 flex flex-col gap-1 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-amber-950">First 10 Onboardings / Subscriptions</p>
                <p className="mt-0.5 text-xs text-amber-800">Limited founding offer</p>
              </div>
              <span className="w-fit rounded-full bg-white px-3 py-1.5 text-xs font-bold text-amber-950 shadow-sm">{remaining} of 10 slots remaining</span>
            </div>
          )}

          {catalog?.plans?.length ? (
            <div className="grid gap-3 md:grid-cols-3">
              {catalog.plans.map((plan) => {
                const selected = planSelected && plan.account_type === selectedType
                const amount = remaining > 0 ? plan.founding_amount : plan.mrp_amount
                const planClaimed = Number(claimedByPlan[plan.account_type]) || 0
                const planRemaining = remaining > 0 ? Math.max(0, 10 - planClaimed) : 0
                return (
                  <article
                    key={plan.account_type}
                    className={`relative flex min-h-56 flex-col rounded-2xl border p-3.5 sm:p-4 ${selected ? 'border-cobalt bg-blue-50/50 shadow-md ring-2 ring-blue-100' : 'border-slate-200 bg-white'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-heading text-lg font-bold capitalize text-obsidian">{plan.account_type}</h3>
                        <p className="mt-1 text-xs text-slate-500">{plan.worker_band} workers</p>
                      </div>
                      {selected && <span className="rounded-full bg-cobalt px-2 py-1 text-[10px] font-bold text-white">Selected</span>}
                    </div>
                    {remaining > 0 && (
                      <div className="mt-2.5 rounded-xl border border-amber-100 bg-amber-50 px-3 py-1.5 text-xs">
                        <span className="font-bold text-amber-950">{planRemaining} slots remaining</span>
                        {planClaimed > 0 && <span className="ml-1 text-amber-800">· {planClaimed} claimed</span>}
                      </div>
                    )}
                    <div className="mt-auto pt-5">
                      {remaining > 0 && <span className="block text-sm text-slate-400 line-through">{formatCurrency(plan.mrp_amount)}</span>}
                      <span className="block font-heading text-3xl font-bold text-obsidian">{formatCurrency(amount)}</span>
                      <span className="mt-1 block text-xs text-slate-500">per month · 1-month trial included</span>
                    </div>
                    <button
                      type="button"
                      className="btn-primary mt-4 min-h-10 w-full"
                      onClick={() => onChoose(plan.account_type)}
                    >
                      {selected ? 'Continue with this plan' : 'Choose Now'}
                    </button>
                  </article>
                )
              })}
            </div>
          ) : (
            error ? (
              <p className="rounded-control border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-900" role="alert">
                {error}
              </p>
            ) : (
              <div className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-control border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600" role="status" aria-live="polite">
                <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-slate-200 border-t-cobalt" aria-hidden="true" />
                <span>Loading current plan prices…</span>
              </div>
            )
          )}

          <button type="button" className="btn-secondary mt-3 min-h-10 w-full border-slate-300 text-obsidian" onClick={onFreeTrial}>
            10 Days Free Trial
          </button>
        </div>
      </section>
    </div>
  )
}

function PaymentHistory({ submissions, loading, error, page, onPageChange, orgName, planStatus }) {
  return (
    <section className="rounded-control border border-slate-200 bg-white p-4">
      <h2 className="font-heading font-bold text-obsidian">Payment history</h2>
      {loading ? (
        <p className="mt-3 text-sm text-slate-500">Loading payment history…</p>
      ) : error ? (
        <>
          <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>
          <ErrorSupportCard compact errorCode="PAYMENT_HISTORY_UNAVAILABLE" orgName={orgName} planStatus={planStatus} />
        </>
      ) : submissions.length ? (
        <div className="mt-3 divide-y divide-slate-100">
          {submissions.slice((page - 1) * paymentHistoryPageSize, page * paymentHistoryPageSize).map((submission) => (
            <article className="py-3 first:pt-0 last:pb-0" key={submission.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-obsidian">{formatCurrency(submission.quoted_amount)} · UTR {submission.utr_reference}</p>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                  submission.status === 'approved'
                    ? 'bg-emerald-50 text-emerald-800'
                    : submission.status === 'rejected'
                      ? 'bg-red-50 text-red-800'
                      : 'bg-amber-50 text-amber-900'
                }`}>{submission.status === 'pending' ? 'Pending approval' : submission.status}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {submission.plan_tier} · {submission.billing_term_months || 1} {Number(submission.billing_term_months) === 1 ? 'month' : 'months'} · {submission.cohort_type || (submission.is_founding_rate ? 'founding' : 'standard')} cohort
                {Number(submission.discount_amount) > 0 ? ` · Saved ${formatCurrency(submission.discount_amount)}` : ''}
              </p>
              <p className="mt-1 text-xs text-slate-500">Payment date {formatDate(submission.payment_date)} · Submitted {formatDate(submission.created_at)}</p>
              {submission.admin_note && <p className="mt-2 text-sm text-slate-700">Admin note: {submission.admin_note}</p>}
            </article>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">No payment submissions yet.</p>
      )}
      {!loading && !error && submissions.length > paymentHistoryPageSize && (
        <ListPagination
          page={page}
          pageSize={paymentHistoryPageSize}
          total={submissions.length}
          onPageChange={onPageChange}
          label="payment records"
        />
      )}
    </section>
  )
}

export default function OwnerBilling({
  state,
  shopId,
  orgName,
  onRefresh,
  onLogout,
  showLogout = false,
  mode = 'strip',
  onOpenSubscription,
  onOpenSupport,
  supportOpensPage = false,
  openPaymentFormRequest = 0,
}) {
  const [history, setHistory] = useState([])
  const [historyPage, setHistoryPage] = useState(1)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [billingTerm, setBillingTerm] = useState(1)
  const [renewalQuoteResult, setRenewalQuoteResult] = useState(null)
  const [paymentFormOpen, setPaymentFormOpen] = useState(() => openPaymentFormRequest > 0)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [utr, setUtr] = useState('')
  const [paymentDate, setPaymentDate] = useState(getIndiaDate())
  const [proofUrl, setProofUrl] = useState('')
  const selectedPlanTier = state.account_type
  const quoteRequestKey = JSON.stringify([
    shopId,
    billingTerm,
    state.billing_status,
    state.current_period_end,
    state.expired_at,
  ])

  useEffect(() => {
    let active = true
    if (mode !== 'page' || !shopId) return undefined

    supabase.rpc('get_shop_renewal_quote', {
      p_shop_id: shopId,
      p_billing_term_months: billingTerm,
    })
      .then(({ data, error: loadError }) => {
        if (loadError) throw loadError
        if (!data || typeof data !== 'object') throw new Error('Renewal quote returned an unexpected response.')
        if (active) setRenewalQuoteResult({ key: quoteRequestKey, quote: data, error: '' })
      })
      .catch((loadError) => {
        if (active) {
          const message = loadError?.message || ''
          const error = loadError?.code === 'PGRST202'
            || /could not find the function public\.get_shop_renewal_quote/i.test(message)
            ? 'The billing database migrations are not deployed yet. Apply the latest migrations and refresh; payment submission stays paused until server pricing is available.'
            : message || 'Unable to load server-priced renewal totals.'
          setRenewalQuoteResult({
            key: quoteRequestKey,
            quote: null,
            error,
          })
        }
      })
    return () => {
      active = false
    }
  }, [billingTerm, mode, quoteRequestKey, shopId])

  const loadHistory = useCallback(async () => {
    if (!shopId) return
    setHistoryError('')
    const { data, error: loadError } = await supabase
      .from('payment_submissions')
      .select('id,plan_tier,quoted_amount,mrp_amount,is_founding_rate,billing_term_months,cohort_type,discount_amount,utr_reference,payment_date,status,admin_note,created_at')
      .eq('organization_id', shopId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (loadError) {
      setHistoryError(loadError.message || 'Unable to load payment history.')
    } else {
      setHistory(data || [])
      setHistoryPage(1)
    }
    setHistoryLoading(false)
  }, [shopId])

  useEffect(() => {
    void Promise.resolve().then(() => loadHistory())
  }, [loadHistory, state.billing_status, state.current_period_end])

  const hasPendingPayment = history.some((submission) => submission.status === 'pending')
  const latestApproved = history.find((submission) => submission.status === 'approved')
  const presentation = getBillingPresentation(state, latestApproved?.quoted_amount)
  const supportText = state.support_contact || 'TallyGo support contact is not configured yet.'
  const instructions = state.payment_instructions || 'Payment instructions are being configured. Contact support before making a payment.'
  const cohortType = state.billing_cohort || (state.is_founding_offer ? 'founding' : 'standard')
  const cohortRateLabel = cohortType === 'founding'
    ? 'Special rate for first 10 businesses'
    : 'Standard rate'
  const quoteReady = renewalQuoteResult?.key === quoteRequestKey
  const quoteLoading = mode === 'page' && Boolean(shopId) && !quoteReady
  const quoteError = quoteReady ? renewalQuoteResult.error : ''
  const selectedQuote = quoteReady ? renewalQuoteResult.quote : null
  const canSubmit = !historyLoading &&
    !hasPendingPayment &&
    state.effective_status !== 'suspended' &&
    state.effective_status !== 'pending_delete' &&
    Boolean(selectedQuote)

  useEffect(() => {
    if (paymentFormOpen && canSubmit) {
      document.getElementById('billing-payment-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [canSubmit, paymentFormOpen])

  async function submitPayment(event) {
    event.preventDefault()
    setFormError('')
    setNotice('')
    setSubmitting(true)
    try {
      const { error: submitError } = await supabase.rpc('submit_billing_payment', {
        p_shop_id: shopId,
        p_plan_tier: selectedPlanTier,
        p_billing_term_months: billingTerm,
        p_utr_reference: utr.trim(),
        p_payment_date: paymentDate,
        p_proof_url: proofUrl.trim() || null,
      })
      if (submitError) throw submitError
      setUtr('')
      setProofUrl('')
      setPaymentFormOpen(false)
      setNotice('Payment reference submitted. The Super Admin will review it.')
      await Promise.all([onRefresh(), loadHistory()])
    } catch (caughtError) {
      setFormError(caughtError?.message || 'Unable to submit payment details.')
    } finally {
      setSubmitting(false)
    }
  }

  if (mode === 'strip') {
    return (
      <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-slate-200 bg-white px-4 py-3 shadow-sm" aria-label="Subscription status">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Subscription</span>
          <StatusPill state={state} paidAmount={latestApproved?.quoted_amount} />
        </div>
        {presentation.showPaymentAction && state.effective_status !== 'suspended' && state.effective_status !== 'pending_delete' && (
          <button type="button" className="btn-primary min-h-10 px-4" onClick={onOpenSubscription}>
            {hasPendingPayment ? 'Payment under review' : 'Submit payment UTR'}
          </button>
        )}
      </section>
    )
  }

  return (
    <div className="space-y-5">
      <section className="rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cobalt">Workspace billing</p>
            <h1 className="mt-1 font-heading text-2xl font-bold text-obsidian">Subscription</h1>
            <p className="mt-1 text-sm text-slate-600">Your plan is locked. Choose to renew for 1, 6, or 12 months. It will be active after payment approval.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill state={state} paidAmount={latestApproved?.quoted_amount} />
            {showLogout && onLogout && <button type="button" className="btn-secondary min-h-10 px-4" onClick={onLogout}>Logout</button>}
          </div>
        </div>
        {(state.effective_status === 'suspended' || state.effective_status === 'pending_delete') ? (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">{state.reason || 'Workspace access is currently restricted.'}</p>
            <p className="mt-1">Contact support: {supportText}</p>
          </div>
        ) : (
          <>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SubscriptionFact label="Current plan" value={`${state.account_type || 'Shop'} · ${state.worker_band || '—'} workers`} />
              <SubscriptionFact
                label="Your rate"
                value={cohortRateLabel}
              />
              <SubscriptionFact
                label="Current billing period"
                value={latestApproved
                  ? `${latestApproved.billing_term_months || 1} ${Number(latestApproved.billing_term_months) === 1 ? 'month' : 'months'}`
                  : state.effective_status === 'trial' ? '10-day trial' : '—'}
              />
              <SubscriptionFact label={state.effective_status === 'trial' ? 'Trial ends' : 'Renewal date'} value={formatDate(state.effective_status === 'trial' ? state.trial_ends_at : state.current_period_end)} />
            </div>
          </>
        )}
      </section>

      {state.effective_status !== 'suspended' && state.effective_status !== 'pending_delete' && (
        <>
          <section className="rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-heading text-lg font-bold text-obsidian">Your locked subscription plan</h2>
                <p className="mt-1 text-sm text-slate-600">Plan changes need Super Admin approval. The prices below are set for your account.</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-bold capitalize text-blue-900">{state.account_type} plan · Locked</span>
                  <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">{cohortRateLabel}</span>
                </div>
              </div>
              <label className="field-label w-full sm:max-w-56">
                Renew for how many months?
                <SelectField className="field-input" aria-label="Billing period" value={billingTerm} onChange={(event) => setBillingTerm(Number(event.target.value))}>
                  <option value="1">1 Month</option>
                  <option value="6">6 Months</option>
                  <option value="12">12 Months</option>
                </SelectField>
              </label>
            </div>

            {cohortType === 'founding' && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                <p className="font-bold">Special rate for the first 10 businesses</p>
                <p className="mt-1 text-xs">This rate is locked to your account and applies to eligible renewals.</p>
              </div>
            )}

            {state.effective_status === 'trial' &&
              state.billing_status !== 'pending_verification' &&
              !hasPendingPayment && (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950" role="status">
                Your 10-day trial is active. Submit payment details before it ends to keep your owner workspace available; the locked plan will activate after Super Admin approval.
              </p>
            )}
            {state.effective_status === 'expired' && !hasPendingPayment && (
              <p className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm leading-6 text-orange-950" role="status">
                {Number(selectedQuote?.overdue_days) > 0
                  ? `Renewal is ${selectedQuote.overdue_days} days overdue (${selectedQuote.overdue_months} full 30-day months). `
                  : 'Your subscription has expired. '}
                {state.reason && <span>{state.reason} </span>}
                Worker attendance can continue, and recorded attendance remains available after owner access is restored.
                <span className="mt-2 block text-xs">Support: {supportText}</span>
              </p>
            )}
            {!hasPendingPayment && (
              <div className="mt-4">
                <PaymentInstructions instructions={instructions} supportText={supportText} />
              </div>
            )}
            {quoteLoading ? (
              <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600" role="status">Calculating server-verified renewal totals…</p>
            ) : quoteError ? (
              <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="alert">{quoteError}</p>
            ) : selectedQuote ? (
              <div className="mt-4 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 sm:p-5">
                <p className="text-sm font-bold capitalize text-blue-950">{selectedPlanTier} plan · {billingTerm} {billingTerm === 1 ? 'month' : 'months'} · {cohortRateLabel}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {Number(selectedQuote.overdue_days) > 0 && (
                    <SubscriptionFact
                      label={`Missed-period charge · ${selectedQuote.overdue_days} days`}
                      value={formatCurrency(selectedQuote.catchup_amount)}
                    />
                  )}
                  <SubscriptionFact label={`${billingTerm}-month subscription charge`} value={formatCurrency(selectedQuote.term_amount)} />
                  <SubscriptionFact label="Total to pay now" value={formatCurrency(selectedQuote.combined_total)} />
                  <SubscriptionFact label="Plan valid until (estimated)" value={formatDate(selectedQuote.valid_until)} />
                </div>
                <p className="mt-3 text-xs leading-5 text-slate-600">
                  Total to pay now = subscription charge {formatCurrency(selectedQuote.term_amount)} + missed-period charge {formatCurrency(selectedQuote.catchup_amount)}. The final valid-until date will be confirmed after Super Admin approval.
                </p>
                {Number(selectedQuote.discount_amount) > 0 && (
                  <p className="mt-3 text-xs font-semibold text-emerald-800">You save {formatCurrency(selectedQuote.discount_amount)} compared to the regular price.</p>
                )}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="alert">Server pricing is unavailable for the locked plan. Refresh billing before submitting payment.</p>
            )}

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-5 text-slate-500">Submit your UTR for verification. The plan activates only after Super Admin approval.</p>
              <button
                type="button"
                className="btn-primary min-h-11 w-full px-5 sm:w-auto"
                disabled={!canSubmit}
                onClick={() => { setPaymentDate(getIndiaDate()); setPaymentFormOpen(true); setFormError('') }}
              >
                {hasPendingPayment ? 'Payment under review' : state.effective_status === 'expired' ? 'Renew subscription' : 'Submit payment UTR'}
              </button>
            </div>
            {state.billing_status === 'pending_verification' && (
              <p className="mt-3 text-sm text-amber-800" role="status">A UTR is already awaiting review. You can track it in payment history below.</p>
            )}

            {paymentFormOpen && canSubmit && (
              <div id="billing-payment-form" className="mt-5 border-t border-slate-100 pt-5">
                <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={submitPayment}>
                  <label className="field-label sm:col-span-2">
                    UTR / transaction reference
                    <input className="field-input" value={utr} onChange={(event) => setUtr(event.target.value)} minLength={6} maxLength={80} required autoComplete="off" />
                  </label>
                  <DatePicker
                    className="sm:col-span-1"
                    label="Payment date"
                    value={paymentDate}
                    onChange={setPaymentDate}
                    max={getIndiaDate()}
                  />
                  <label className="field-label">
                    Proof link (optional, HTTPS)
                    <input className="field-input" type="url" value={proofUrl} onChange={(event) => setProofUrl(event.target.value)} placeholder="https://…" maxLength={2048} />
                  </label>
                  <p className="text-sm font-semibold text-slate-700 sm:col-span-2">
                    Submitting total {formatCurrency(selectedQuote.combined_total)} ({formatCurrency(selectedQuote.catchup_amount)} catch-up + {formatCurrency(selectedQuote.term_amount)} renewal) for {selectedPlanTier}, {billingTerm} {billingTerm === 1 ? 'month' : 'months'}.
                  </p>
                  <p className="text-sm text-slate-600 sm:col-span-2">Projected valid until {formatDate(selectedQuote.valid_until)}. Final coverage starts when approved.</p>
                  {formError && (
                    <div className="space-y-2 sm:col-span-2">
                      <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>
                      <ErrorSupportCard compact errorCode="SUBSCRIPTION_REQUEST_FAILED" orgName={orgName} planStatus={state.effective_status} />
                    </div>
                  )}
                  <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
                    <button type="button" className="btn-secondary min-h-10 px-4" onClick={() => setPaymentFormOpen(false)} disabled={submitting}>Cancel</button>
                    <button type="submit" className="btn-primary min-h-10 px-4" disabled={submitting}>
                      {submitting ? 'Submitting…' : 'Submit for approval'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>

          {notice && <p className="rounded-control bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
          {formError && !paymentFormOpen && (
            <div className="space-y-2">
              <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>
              <ErrorSupportCard compact errorCode="SUBSCRIPTION_REQUEST_FAILED" orgName={orgName} planStatus={state.effective_status} />
            </div>
          )}
          <PaymentHistory submissions={history} loading={historyLoading} error={historyError} page={historyPage} onPageChange={setHistoryPage} orgName={orgName} planStatus={state.effective_status} />
          {onOpenSupport && <SupportHubTrigger onClick={onOpenSupport} opensDialog={!supportOpensPage} />}
        </>
      )}
    </div>
  )
}

function SubscriptionFact({ label, value }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-bold capitalize text-obsidian">{value}</p>
    </div>
  )
}

function PaymentInstructions({ instructions, supportText }) {
  const [qrFailed, setQrFailed] = useState(false)
  const configuredQr = String(import.meta.env.VITE_PAYMENT_QR_IMAGE_URL || '').trim()
  const defaultQr = `${import.meta.env.BASE_URL}payment-qr.jpeg`
  const qrSource = configuredQr
    ? configuredQr.startsWith('/') && import.meta.env.BASE_URL !== '/'
      ? `${import.meta.env.BASE_URL}${configuredQr.slice(1)}`
      : configuredQr
    : defaultQr
  const safeQr = !configuredQr
    || configuredQr.startsWith('/')
    || /^https:\/\/\S+$/i.test(configuredQr)
    || (import.meta.env.DEV && /^http:\/\/localhost(?::\d+)?\/\S*$/i.test(configuredQr))

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(10rem,0.75fr)_minmax(0,1.25fr)]">
      <section className="flex flex-col items-center rounded-control border border-slate-200 bg-white p-4 text-center">
        <h2 className="font-bold text-obsidian">Payment QR</h2>
        {safeQr && !qrFailed ? (
          <img
            src={qrSource}
            alt="TallyGo payment QR code"
            className="mt-3 aspect-square w-36 rounded-xl border border-slate-200 object-contain p-1"
            onError={() => setQrFailed(true)}
          />
        ) : (
          <div className="mt-3 grid aspect-square w-36 place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs leading-5 text-slate-500">
            Payment QR will appear here when configured.
          </div>
        )}
        <p className="mt-2 text-sm font-bold text-obsidian">Scan &amp; Pay here</p>
      </section>
      <section className="rounded-control border border-blue-100 bg-blue-50/70 p-4 text-sm text-blue-950">
        <h2 className="font-bold">Manual payment instructions</h2>
        <p className="mt-1 whitespace-pre-wrap leading-6">{instructions}</p>
        <p className="mt-2 text-xs">Support: {supportText}</p>
      </section>
    </div>
  )
}
