import { useCallback, useEffect, useState } from 'react'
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

export default function OwnerBilling({ state, shopId, onRefresh, onLogout, blocking = false }) {
  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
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

  async function submitPayment(event) {
    event.preventDefault()
    setFormError('')
    setNotice('')
    setSubmitting(true)
    try {
      const { error: submitError } = await supabase.rpc('submit_billing_payment', {
        p_shop_id: shopId,
        p_plan_tier: state.account_type,
        p_utr_reference: utr.trim(),
        p_payment_date: paymentDate,
        p_proof_url: proofUrl.trim() || null,
      })
      if (submitError) throw submitError
      setUtr('')
      setProofUrl('')
      setModalOpen(false)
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
                onSubmit={() => setModalOpen(true)}
              />
              {state.show_offer_cards && (
                <SubscriptionOffers
                  catalog={{ plans: state.offers, founding_slots_remaining: state.founding_slots_remaining }}
                  selectedType={state.account_type}
                />
              )}
              <PaymentHistory submissions={history} loading={historyLoading} error={historyError} />
            </>
          )}
          {notice && <p className="rounded-control bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
          {formError && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>}
        </section>
        {modalOpen && (
          <PaymentModal
            accountType={state.account_type}
            amount={state.monthly_amount}
            instructions={instructions}
            paymentDate={paymentDate}
            setPaymentDate={setPaymentDate}
            proofUrl={proofUrl}
            setProofUrl={setProofUrl}
            utr={utr}
            setUtr={setUtr}
            error={formError}
            submitting={submitting}
            onClose={() => setModalOpen(false)}
            onSubmit={submitPayment}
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
          <button type="button" className="text-sm font-bold text-blue-700 hover:text-blue-900 disabled:cursor-not-allowed disabled:text-slate-400" onClick={() => setModalOpen(true)} disabled={hasPendingPayment}>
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
              onSubmit={() => setModalOpen(true)}
            />
          </div>
        </section>
      )}

      {state.show_offer_cards && (
        <SubscriptionOffers
          catalog={{ plans: state.offers, founding_slots_remaining: state.founding_slots_remaining }}
          selectedType={state.account_type}
        />
      )}
      {notice && <p className="rounded-control bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {formError && !modalOpen && <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">{formError}</p>}
      {modalOpen && (
        <PaymentModal
          accountType={state.account_type}
          amount={state.monthly_amount}
          instructions={instructions}
          paymentDate={paymentDate}
          setPaymentDate={setPaymentDate}
          proofUrl={proofUrl}
          setProofUrl={setProofUrl}
          utr={utr}
          setUtr={setUtr}
          error={formError}
          submitting={submitting}
          onClose={() => setModalOpen(false)}
          onSubmit={submitPayment}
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
