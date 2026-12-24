import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/ui/Icon'
import { getIndiaDate } from '../../utils/date'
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
    ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(date)
    : '—'
}

function StatusPill({ state }) {
  const status = state.billing_status === 'pending_verification'
    ? 'Pending Approval'
    : state.effective_status === 'trial'
      ? `10-Day Trial (${state.days_remaining ?? 0} days left)`
      : state.effective_status === 'active'
        ? `Active until ${formatDate(state.current_period_end)}`
        : state.effective_status === 'suspended'
          ? 'Suspended'
          : state.effective_status === 'pending_delete'
            ? 'Deletion pending'
            : 'Expired'
  const color = state.effective_status === 'suspended' || state.effective_status === 'pending_delete'
    ? 'border-red-200 bg-red-50 text-red-800'
    : state.effective_status === 'expired' || state.billing_status === 'pending_verification'
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : state.effective_status === 'active'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : 'border-blue-200 bg-blue-50 text-blue-800'

  return <span className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-bold ${color}`}>{status}</span>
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
            {remaining} founding {remaining === 1 ? 'slot' : 'slots'} remaining
          </span>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {catalog.plans.map((plan) => {
          const selected = plan.account_type === selectedType
          return (
            <article
              className={`rounded-control border p-4 ${selected ? 'border-blue-300 bg-blue-50/60 ring-2 ring-blue-100' : 'border-slate-200 bg-white'}`}
              key={plan.account_type}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-heading font-bold capitalize text-obsidian">{plan.account_type}</h3>
                  <p className="mt-1 text-xs text-slate-500">{plan.worker_band} workers</p>
                </div>
                {remaining > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900">
                    First 10 onboardings
                  </span>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-baseline gap-2">
                {remaining > 0 && <span className="text-sm text-slate-500 line-through">{formatCurrency(plan.mrp_amount)}</span>}
                <span className="text-2xl font-bold tabular-nums text-obsidian">
                  {formatCurrency(remaining > 0 ? plan.founding_amount : plan.mrp_amount)}
                </span>
                <span className="text-xs text-slate-500">/ month</span>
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
              <p className="mt-1 text-xs text-slate-500">Paid {formatDate(submission.payment_date)} · Submitted {formatDate(submission.created_at)}</p>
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

export default function OwnerBilling({ state, shopId, onRefresh, onLogout, blocking = false, modalRequest = 0 }) {
  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [planModalOpen, setPlanModalOpen] = useState(false)
  const [reminderModalOpen, setReminderModalOpen] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [utr, setUtr] = useState('')
  const [paymentDate, setPaymentDate] = useState(getIndiaDate())
  const [proofUrl, setProofUrl] = useState('')
  const reminderTimer = useRef(null)

  const loadHistory = useCallback(async () => {
    if (!shopId) return
    setHistoryError('')
    const { data, error: loadError } = await supabase
      .from('payment_submissions')
      .select('id,quoted_amount,utr_reference,payment_date,status,admin_note,created_at')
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
  }, [loadHistory])

  useEffect(() => {
    if (modalRequest > 0) {
      setReminderModalOpen(false)
      setPlanModalOpen(true)
    }
  }, [modalRequest])

  useEffect(() => {
    if (!shopId || !state?.show_offer_cards || !state?.expiring_soon) return
    const key = `tallygo_subscription_plan_prompt_${shopId}`
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, '1')
      setPlanModalOpen(true)
    }
  }, [shopId, state?.show_offer_cards, state?.expiring_soon])

  useEffect(() => () => {
    if (reminderTimer.current) window.clearTimeout(reminderTimer.current)
  }, [])

  function closePlanWithReminder() {
    setPlanModalOpen(false)
    setReminderModalOpen(false)
    if (reminderTimer.current) window.clearTimeout(reminderTimer.current)
    reminderTimer.current = window.setTimeout(() => setReminderModalOpen(true), 2000)
  }

  function openPaymentForPlan(plan) {
    setSelectedPlan(plan)
    setPlanModalOpen(false)
    setReminderModalOpen(false)
    setModalOpen(true)
  }

  function closePaymentModal() {
    setModalOpen(false)
  }

  async function submitPayment(event) {
    event.preventDefault()
    setFormError('')
    setNotice('')
    setSubmitting(true)
    try {
      const { error: submitError } = await supabase.rpc('submit_billing_payment', {
        p_shop_id: shopId,
        p_plan_tier: selectedPlan?.account_type || state.account_type,
        p_utr_reference: utr.trim(),
        p_payment_date: paymentDate,
        p_proof_url: proofUrl.trim() || null,
      })
      if (submitError) throw submitError
      setUtr('')
      setProofUrl('')
      setModalOpen(false)
      setPlanModalOpen(false)
      setReminderModalOpen(false)
      setNotice('Payment reference submitted. The Super Admin will review it.')
      await Promise.all([onRefresh(), loadHistory()])
    } catch (caughtError) {
      setFormError(caughtError?.message || 'Unable to submit payment details.')
    } finally {
      setSubmitting(false)
    }
  }

  const hasPendingPayment = history.some((submission) => submission.status === 'pending')
  const statusPill = <StatusPill state={state} />
  const statusMessage = state.effective_status === 'suspended'
    ? state.reason || 'Workspace access is suspended.'
    : state.effective_status === 'pending_delete'
      ? state.reason || 'Permanent deletion is pending.'
      : state.effective_status === 'pending_verification'
        ? 'Your payment is awaiting Super Admin review.'
        : state.effective_status === 'expired'
          ? 'Your subscription period has ended. Submit a payment reference to restore workspace access.'
          : ''
  const supportText = state.support_contact || 'TallyGo support contact is not configured yet.'
  const instructions = state.payment_instructions || 'Payment instructions are being configured. Contact support before making a payment.'

  if (blocking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <section className="w-full max-w-3xl space-y-4 rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {statusPill}
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={onLogout}>Logout</button>
          </div>
          <div>
            <h1 className="font-heading text-2xl font-bold text-obsidian">
              {state.effective_status === 'suspended'
                ? 'Workspace suspended'
                : state.effective_status === 'pending_delete'
                  ? 'Deletion request in progress'
                  : state.effective_status === 'pending_verification'
                    ? 'Payment under review'
                  : 'Subscription expired'}
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">{statusMessage}</p>
          </div>
          {state.effective_status === 'suspended' || state.effective_status === 'pending_delete' ? (
            <div className="rounded-control border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              Contact support: <span className="font-bold">{supportText}</span>
            </div>
          ) : (
            <>
              <PaymentInstructions instructions={instructions} supportText={supportText} />
              <BillingActions
                state={state}
                history={history}
                hasPendingPayment={hasPendingPayment}
                onSubmit={() => { setReminderModalOpen(false); setPlanModalOpen(true) }}
              />
              <PaymentHistory submissions={history} loading={historyLoading} error={historyError} />
            </>
          )}
          {notice && <p className="rounded-control bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
          {formError && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>}
        </section>
        {modalOpen && (
          <PaymentModal
            accountType={selectedPlan?.account_type || state.account_type}
            amount={selectedPlan
              ? (state.founding_slots_remaining > 0 ? selectedPlan.founding_amount : selectedPlan.mrp_amount)
              : state.monthly_amount}
            instructions={instructions}
            paymentDate={paymentDate}
            setPaymentDate={setPaymentDate}
            proofUrl={proofUrl}
            setProofUrl={setProofUrl}
            utr={utr}
            setUtr={setUtr}
            error={formError}
            submitting={submitting}
            onClose={closePaymentModal}
            onSubmit={submitPayment}
          />
        )}
        {planModalOpen && state.show_offer_cards && (
          <PlanSelectionModal
            state={state}
            selectedType={state.account_type}
            onSelect={openPaymentForPlan}
            onClose={closePlanWithReminder}
          />
        )}
        {reminderModalOpen && (
          <SubscriptionReminderModal
            state={state}
            instructions={instructions}
            supportText={supportText}
            hasPendingPayment={hasPendingPayment}
            onSubmit={() => openPaymentForPlan({
              account_type: state.account_type,
              mrp_amount: state.mrp_amount,
              founding_amount: state.monthly_amount,
              worker_band: state.worker_band,
            })}
            onClose={() => setReminderModalOpen(false)}
          />
        )}
      </main>
    )
  }

  return (
    <div className="mb-5 space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Subscription</span>
          {statusPill}
        </div>
        {state.show_offer_cards && state.effective_status !== 'suspended' && state.effective_status !== 'pending_delete' && (
          <button type="button" className="text-sm font-bold text-blue-700 hover:text-blue-900 disabled:cursor-not-allowed disabled:text-slate-400" onClick={() => { setReminderModalOpen(false); setPlanModalOpen(true) }} disabled={hasPendingPayment}>
            {hasPendingPayment ? 'Payment under review' : 'Submit payment UTR'}
          </button>
        )}
      </section>

      {state.expiring_soon && (
        <section className="rounded-card border border-amber-200 bg-amber-50 p-4 shadow-sm sm:p-5" role="status">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <h2 className="font-heading font-bold text-amber-950">
                {state.effective_status === 'trial' ? 'Your free trial is ending soon' : 'Your monthly plan is expiring soon'}
              </h2>
              <p className="mt-1 text-sm leading-6 text-amber-900">
                {state.days_remaining} {state.days_remaining === 1 ? 'day' : 'days'} remaining · Monthly amount {formatCurrency(state.monthly_amount)}.
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-amber-950">{instructions}</p>
              <p className="mt-1 text-xs text-amber-900">Support: {supportText}</p>
            </div>
            <BillingActions
              state={state}
              history={history}
              hasPendingPayment={hasPendingPayment}
              onSubmit={() => { setReminderModalOpen(false); setPlanModalOpen(true) }}
            />
          </div>
        </section>
      )}

      {notice && <p className="rounded-control bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {formError && !modalOpen && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>}
      {modalOpen && (
        <PaymentModal
          accountType={selectedPlan?.account_type || state.account_type}
          amount={selectedPlan
            ? (state.founding_slots_remaining > 0 ? selectedPlan.founding_amount : selectedPlan.mrp_amount)
            : state.monthly_amount}
          instructions={instructions}
          paymentDate={paymentDate}
          setPaymentDate={setPaymentDate}
          proofUrl={proofUrl}
          setProofUrl={setProofUrl}
          utr={utr}
          setUtr={setUtr}
          error={formError}
          submitting={submitting}
          onClose={closePaymentModal}
          onSubmit={submitPayment}
        />
      )}
      {planModalOpen && state.show_offer_cards && (
        <PlanSelectionModal
          state={state}
          selectedType={state.account_type}
          onSelect={openPaymentForPlan}
          onClose={closePlanWithReminder}
        />
      )}
      {reminderModalOpen && (
        <SubscriptionReminderModal
          state={state}
          instructions={instructions}
          supportText={supportText}
          hasPendingPayment={hasPendingPayment}
          onSubmit={() => openPaymentForPlan({
            account_type: state.account_type,
            mrp_amount: state.mrp_amount,
            founding_amount: state.monthly_amount,
            worker_band: state.worker_band,
          })}
          onClose={() => setReminderModalOpen(false)}
        />
      )}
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

function BillingActions({ state, hasPendingPayment, onSubmit }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn-primary min-h-10 px-4"
        onClick={onSubmit}
        disabled={hasPendingPayment || state.effective_status === 'suspended' || state.effective_status === 'pending_delete'}
      >
        {hasPendingPayment ? 'Payment under review' : 'Submit Payment Proof (UTR)'}
      </button>
    </div>
  )
}

function PlanSelectionModal({ state, selectedType, onSelect, onClose }) {
  const offers = Array.isArray(state.offers) ? state.offers : []
  const remaining = Number(state.founding_slots_remaining) || 0

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[180] grid place-items-center bg-slate-950/55 p-2 backdrop-blur-sm sm:p-5" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Cancel and close plan selection" onClick={onClose} />
      <section
        className="relative my-auto max-h-[calc(100vh-1rem)] w-full max-w-5xl overflow-y-auto rounded-[20px] border border-white/70 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.28)] sm:max-h-[calc(100vh-2.5rem)] sm:rounded-[24px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-selection-title"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-4 py-4 backdrop-blur sm:px-6 sm:py-5">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-cobalt">TallyGo subscription</p>
            <h2 id="plan-selection-title" className="mt-1 font-heading text-xl font-bold text-obsidian sm:text-2xl">Choose your TallyGo plan</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600 sm:text-sm">
              Every new workspace starts with a 10-day free trial. Select the plan that fits your team.
            </p>
          </div>
          <button
            type="button"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:bg-slate-50 hover:text-obsidian"
            onClick={onClose}
            aria-label="Close plan selection"
            title="Close"
          >
            <Icon name="close" size={20} />
          </button>
        </header>

        <div className="p-4 sm:p-6">
          {remaining > 0 && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-sm font-bold text-amber-950">Founding offer available</p>
              <span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-amber-900 shadow-sm">
                {remaining} {remaining === 1 ? 'slot' : 'slots'} remaining
              </span>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            {offers.map((plan) => {
              const selected = plan.account_type === selectedType
              const amount = remaining > 0 ? plan.founding_amount : plan.mrp_amount
              return (
                <button
                  type="button"
                  key={plan.account_type}
                  onClick={() => onSelect(plan)}
                  className={`group relative min-h-[230px] overflow-hidden rounded-2xl border p-5 text-left transition duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 ${
                    selected
                      ? 'border-cobalt bg-gradient-to-br from-blue-50 to-white shadow-[0_14px_35px_rgba(37,99,235,0.14)]'
                      : 'border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)] hover:-translate-y-1 hover:border-blue-300 hover:shadow-[0_16px_36px_rgba(15,23,42,0.12)]'
                  }`}
                >
                  {selected && (
                    <span className="absolute right-4 top-4 rounded-full bg-cobalt px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                      Your plan
                    </span>
                  )}
                  {remaining > 0 && (
                    <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-900">
                      Founding offer
                    </span>
                  )}
                  <div className={remaining > 0 ? 'mt-5' : ''}>
                    <h3 className="font-heading text-xl font-bold capitalize text-obsidian">{plan.account_type}</h3>
                    <p className="mt-1 text-sm font-medium text-slate-500">{plan.worker_band} workers</p>
                  </div>
                  <div className="mt-6">
                    {remaining > 0 && (
                      <p className="mb-1 text-sm text-slate-400 line-through">{formatCurrency(plan.mrp_amount)}</p>
                    )}
                    <div className="flex items-end gap-2">
                      <span className="font-heading text-3xl font-bold tabular-nums text-obsidian">{formatCurrency(amount)}</span>
                      <span className="pb-1 text-sm font-medium text-slate-500">/ month</span>
                    </div>
                  </div>
                  <div className="absolute inset-x-5 bottom-5 flex min-h-11 items-center justify-between rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition group-hover:bg-cobalt">
                    <span>Submit payment proof</span>
                    <span aria-hidden="true">→</span>
                  </div>
                </button>
              )
            })}
          </div>

          <p className="mt-4 text-center text-xs leading-5 text-slate-500">
            No payment gateway is used. Submit your UTR reference for Super Admin approval.
          </p>
        </div>
      </section>
    </div>
  )
}

function SubscriptionReminderModal({ state, instructions, supportText, hasPendingPayment, onSubmit, onClose }) {
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const statusTitle = state.effective_status === 'trial'
    ? `10-Day Trial (${state.days_remaining ?? 0} days left)`
    : `Subscription (${state.days_remaining ?? 0} days left)`

  return (
    <div className="fixed inset-0 z-[190] grid place-items-center bg-slate-950/55 p-3 backdrop-blur-sm sm:p-5" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close subscription reminder" onClick={onClose} />
      <section
        className="relative max-h-[calc(100vh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-[20px] border border-amber-200 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.30)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscription-reminder-title"
      >
        <header className="flex items-start justify-between gap-4 border-b border-amber-100 bg-amber-50/70 px-5 py-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-800">Subscription</p>
            <h2 id="subscription-reminder-title" className="mt-1 font-heading text-lg font-bold text-amber-950">{statusTitle}</h2>
          </div>
          <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-slate-500 shadow-sm" onClick={onClose} aria-label="Close subscription reminder" title="Close">
            <Icon name="close" size={20} />
          </button>
        </header>
        <div className="p-5 sm:p-6">
          <h3 className="font-heading text-xl font-bold text-obsidian">Your free trial is ending soon</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {state.days_remaining} {state.days_remaining === 1 ? 'day' : 'days'} remaining · Monthly amount {formatCurrency(state.monthly_amount)}.
          </p>
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4">
            <p className="text-sm font-bold text-blue-950">Payment instructions</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-blue-950">{instructions}</p>
            <p className="mt-2 text-xs text-blue-900">Support: {supportText}</p>
          </div>
          <button type="button" className="btn-primary mt-5 min-h-12 w-full" onClick={onSubmit} disabled={hasPendingPayment}>
            {hasPendingPayment ? 'Payment under review' : 'Submit Payment Proof (UTR)'}
          </button>
        </div>
      </section>
    </div>
  )
}

function PaymentModal({
  accountType,
  amount,
  instructions,
  paymentDate,
  setPaymentDate,
  proofUrl,
  setProofUrl,
  utr,
  setUtr,
  error,
  submitting,
  onClose,
  onSubmit,
}) {
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-obsidian/50 p-3 backdrop-blur-sm sm:p-6" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close payment form" onClick={onClose} />
      <section className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-card border border-slate-200 bg-white p-5 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="payment-title">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="payment-title" className="font-heading text-xl font-bold text-obsidian">Submit payment reference</h2>
            <p className="mt-1 text-sm text-slate-600">{accountType} plan · {formatCurrency(amount)} / month</p>
          </div>
          <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100" onClick={onClose} aria-label="Close payment form">
            <Icon name="close" size={18} />
          </button>
        </div>
        <p className="mt-4 whitespace-pre-wrap rounded-control bg-blue-50 p-3 text-sm leading-6 text-blue-950">{instructions}</p>
        <form className="mt-4 space-y-4" onSubmit={onSubmit}>
          <label className="field-label">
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
          {error && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={onClose} disabled={submitting}>Cancel</button>
            <button type="submit" className="btn-primary min-h-10 px-4" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit for approval'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
