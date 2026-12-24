import { useCallback, useEffect, useState } from 'react'
import { getIndiaDate } from '../../utils/date'
import { getBillingPlanQuote, getBillingPresentation, getInitialBillingPlanTier } from '../../utils/billing'
import SelectField from '../../components/ui/SelectField'
import { supabase } from '../../lib/supabase'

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

function PaymentHistory({ submissions, loading, error }) {
  return (
    <section className="rounded-control border border-slate-200 bg-white p-4">
      <h2 className="font-heading font-bold text-obsidian">Payment history</h2>
      {loading ? (
        <p className="mt-3 text-sm text-slate-500">Loading payment history…</p>
      ) : error ? (
        <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>
      ) : submissions.length ? (
        <div className="mt-3 divide-y divide-slate-100">
          {submissions.map((submission) => (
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
    </section>
  )
}

export default function OwnerBilling({
  state,
  shopId,
  onRefresh,
  onLogout,
  showLogout = false,
  mode = 'strip',
  onOpenSubscription,
  preferredPlanTier,
  openPaymentFormRequest = 0,
}) {
  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [billingTerm, setBillingTerm] = useState(1)
  const [selectedPlanTier, setSelectedPlanTier] = useState(
    () => getInitialBillingPlanTier(state.account_type, preferredPlanTier, state.offers),
  )
  const [paymentFormOpen, setPaymentFormOpen] = useState(() => openPaymentFormRequest > 0)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [utr, setUtr] = useState('')
  const [paymentDate, setPaymentDate] = useState(getIndiaDate())
  const [proofUrl, setProofUrl] = useState('')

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
  const cohortType = state.is_founding_offer || (
    state.is_founding_offer_eligible && Number(state.founding_slots_remaining) > 0
  ) ? 'founding' : 'standard'
  const selectedQuote = getBillingPlanQuote(state.offers, cohortType, selectedPlanTier, billingTerm)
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
            <p className="mt-1 text-sm text-slate-600">Choose a plan and billing period. Payments are verified manually; no payment gateway is used.</p>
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
                label="Pricing cohort"
                value={`${state.is_founding_offer ? 'Founding' : cohortType === 'founding' ? 'Founding eligible' : 'Standard'}${cohortType === 'founding' ? ` · ${state.founding_slots_remaining} left` : ''}`}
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
                <h2 className="font-heading text-lg font-bold text-obsidian">Choose a subscription plan</h2>
                <p className="mt-1 text-sm text-slate-600">Prices and savings are calculated from the server-verified {cohortType} price schedule.</p>
              </div>
              <label className="field-label w-full sm:max-w-56">
                Billing period
                <SelectField className="field-input" aria-label="Billing period" value={billingTerm} onChange={(event) => setBillingTerm(Number(event.target.value))}>
                  <option value="1">1 Month</option>
                  <option value="6">6 Months</option>
                  <option value="12">12 Months</option>
                </SelectField>
              </label>
            </div>

            {cohortType === 'founding' && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                <p className="font-bold">Founding offer · First 10 onboardings / subscriptions only</p>
                <p className="mt-1 text-xs">Your founding rate is confirmed again by the server when payment is reviewed.</p>
              </div>
            )}

            <div className="mt-4 grid items-stretch gap-3 md:grid-cols-3">
              {(state.offers || []).map((plan) => {
                const quote = getBillingPlanQuote(state.offers, cohortType, plan.account_type, billingTerm)
                const selected = plan.account_type === selectedPlanTier
                return (
                  <button
                    type="button"
                    key={plan.account_type}
                    onClick={() => setSelectedPlanTier(plan.account_type)}
                    aria-pressed={selected}
                    className={`flex min-h-52 flex-col rounded-2xl border p-4 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 sm:p-5 ${
                      selected ? 'border-cobalt bg-blue-50/60 shadow-[0_12px_30px_rgba(37,99,235,0.12)]' : 'border-slate-200 bg-white hover:border-blue-300 hover:shadow-md'
                    }`}
                  >
                    <div className="flex min-h-12 items-start justify-between gap-2">
                      <div>
                        <h3 className="font-heading text-lg font-bold capitalize text-obsidian">{plan.account_type}</h3>
                        <p className="mt-1 text-xs text-slate-500">{plan.worker_band} workers</p>
                      </div>
                      {selected && <span className="rounded-full bg-cobalt px-2.5 py-1 text-[10px] font-bold text-white">Selected</span>}
                    </div>
                    <div className="mt-5">
                      {quote?.discount_amount > 0 && <p className="text-sm text-slate-400 line-through">{formatCurrency(quote.base_amount)}</p>}
                      <p className="font-heading text-2xl font-bold tabular-nums text-obsidian">{quote ? formatCurrency(quote.quoted_amount) : '—'}</p>
                      <p className="mt-1 text-xs text-slate-500">total for {billingTerm} {billingTerm === 1 ? 'month' : 'months'}</p>
                    </div>
                    <div className="mt-auto pt-4">
                      {quote?.discount_amount > 0
                        ? <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">Save {formatCurrency(quote.discount_amount)}</span>
                        : <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">{cohortType === 'standard' ? 'Standard rate' : 'Monthly rate'}</span>}
                    </div>
                  </button>
                )
              })}
            </div>

            {selectedQuote ? (
              <div className="mt-5 grid gap-4 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
                <div>
                  <p className="text-sm font-bold text-blue-950">{selectedPlanTier} · {billingTerm} {billingTerm === 1 ? 'month' : 'months'}</p>
                  <p className="mt-1 text-sm text-blue-900">
                    {selectedQuote.discount_amount > 0
                      ? `List ${formatCurrency(selectedQuote.base_amount)} · Savings ${formatCurrency(selectedQuote.discount_amount)}`
                      : `${cohortType === 'founding' ? 'Founding' : 'Standard'} subscription rate`}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">Total payable</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-obsidian">{formatCurrency(selectedQuote.quoted_amount)}</p>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="alert">Server pricing is unavailable for this selection. Refresh billing before submitting payment.</p>
            )}

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-5 text-slate-500">Submit your UTR for verification. The plan activates only after Super Admin approval.</p>
              <button
                type="button"
                className="btn-primary min-h-11 w-full px-5 sm:w-auto"
                disabled={!canSubmit}
                onClick={() => { setPaymentFormOpen((open) => !open); setFormError('') }}
              >
                {hasPendingPayment ? 'Payment under review' : state.effective_status === 'active' ? 'Renew subscription' : 'Submit payment UTR'}
              </button>
            </div>
            {state.billing_status === 'pending_verification' && (
              <p className="mt-3 text-sm text-amber-800" role="status">A UTR is already awaiting review. You can track it in payment history below.</p>
            )}

            {paymentFormOpen && canSubmit && (
              <div id="billing-payment-form" className="mt-5 border-t border-slate-100 pt-5">
                <PaymentInstructions instructions={instructions} supportText={supportText} />
                <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={submitPayment}>
                  <label className="field-label sm:col-span-2">
                    UTR / transaction reference
                    <input className="field-input" value={utr} onChange={(event) => setUtr(event.target.value)} minLength={6} maxLength={80} required autoComplete="off" />
                  </label>
                  <label className="field-label">
                    Payment date
                    <input className="field-input" type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} max={getIndiaDate()} required />
                  </label>
                  <label className="field-label">
                    Proof link (optional, HTTPS)
                    <input className="field-input" type="url" value={proofUrl} onChange={(event) => setProofUrl(event.target.value)} placeholder="https://…" maxLength={2048} />
                  </label>
                  <p className="text-sm font-semibold text-slate-700 sm:col-span-2">
                    Submitting {formatCurrency(selectedQuote.quoted_amount)} for {selectedPlanTier}, {billingTerm} {billingTerm === 1 ? 'month' : 'months'}.
                  </p>
                  {formError && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800 sm:col-span-2" role="alert">{formError}</p>}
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
          {formError && !paymentFormOpen && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>}
          <PaymentHistory submissions={history} loading={historyLoading} error={historyError} />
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
  return (
    <section className="rounded-control border border-blue-100 bg-blue-50/70 p-4 text-sm text-blue-950">
      <h2 className="font-bold">Manual payment instructions</h2>
      <p className="mt-1 whitespace-pre-wrap leading-6">{instructions}</p>
      <p className="mt-2 text-xs">Support: {supportText}</p>
    </section>
  )
}
