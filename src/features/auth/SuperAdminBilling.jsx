import { useCallback, useEffect, useMemo, useState } from 'react'
import Icon from '../../components/ui/Icon'
import ListPagination from '../../components/ui/ListPagination'
import { supabase } from '../../lib/supabase'
import { getFunctionErrorMessage } from '../../utils/functionError'

const pageSize = 10
const initialConfig = {
  founding_slots_total: '10',
  shop_mrp_amount: '699',
  shop_offer_amount: '499',
  showroom_mrp_amount: '1499',
  showroom_offer_amount: '1199',
  factory_mrp_amount: '2999',
  factory_offer_amount: '2499',
  payment_instructions: '',
  support_contact: '',
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)
}

function getPlan(catalog, type) {
  return catalog?.plans?.find((plan) => plan.account_type === type) || {}
}

function getEditableConfig(catalog) {
  return {
    founding_slots_total: String(catalog?.founding_slots_total ?? 10),
    shop_mrp_amount: String(getPlan(catalog, 'shop').mrp_amount ?? 699),
    shop_offer_amount: String(getPlan(catalog, 'shop').founding_amount ?? 499),
    showroom_mrp_amount: String(getPlan(catalog, 'showroom').mrp_amount ?? 1499),
    showroom_offer_amount: String(getPlan(catalog, 'showroom').founding_amount ?? 1199),
    factory_mrp_amount: String(getPlan(catalog, 'factory').mrp_amount ?? 2999),
    factory_offer_amount: String(getPlan(catalog, 'factory').founding_amount ?? 2499),
    payment_instructions: catalog?.payment_instructions || '',
    support_contact: catalog?.support_contact || '',
  }
}

function formatDate(value, withTime = false) {
  if (!value) return 'Not set'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not set'
  return date.toLocaleString('en-IN', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' })
}

function statusLabel(status) {
  const labels = {
    pending_verification: 'Pending approval',
    pending_delete: 'Deletion pending',
  }
  return labels[status] || (status ? `${status.charAt(0).toUpperCase()}${status.slice(1)}` : 'Unknown')
}

function StatusPill({ status }) {
  const styles = {
    trial: 'border-blue-200 bg-blue-50 text-blue-700',
    active: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    pending_verification: 'border-amber-200 bg-amber-50 text-amber-800',
    expired: 'border-orange-200 bg-orange-50 text-orange-800',
    suspended: 'border-red-200 bg-red-50 text-red-700',
    pending_delete: 'border-red-300 bg-red-100 text-red-900',
    pending: 'border-amber-200 bg-amber-50 text-amber-800',
    approved: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    rejected: 'border-red-200 bg-red-50 text-red-700',
    processing: 'border-blue-200 bg-blue-50 text-blue-700',
    failed: 'border-red-200 bg-red-50 text-red-700',
  }
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${styles[status] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>
      {statusLabel(status)}
    </span>
  )
}

function AdminActionModal({ title, children, confirmLabel, busy, onConfirm, onClose, tone = 'primary' }) {
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-4" role="presentation">
      <section
        aria-labelledby="billing-action-title"
        aria-modal="true"
        className="my-auto w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
        role="dialog"
      >
        <h2 className="text-lg font-extrabold text-obsidian" id="billing-action-title">{title}</h2>
        <div className="mt-4 space-y-4">{children}</div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary min-h-10 px-4" disabled={busy} onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={tone === 'danger'
              ? 'min-h-10 rounded-control bg-red-700 px-4 font-bold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60'
              : 'btn-primary min-h-10 px-4'}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}

function FormField({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

function ActionButton({ children, onClick, danger = false, disabled = false }) {
  return (
    <button
      type="button"
      className={danger
        ? 'min-h-9 rounded-lg border border-red-200 px-3 text-xs font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50'
        : 'min-h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50'}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

export default function SuperAdminBilling() {
  const [organizations, setOrganizations] = useState([])
  const [payments, setPayments] = useState([])
  const [deletionJobs, setDeletionJobs] = useState([])
  const [auditEntries, setAuditEntries] = useState([])
  const [catalog, setCatalog] = useState(null)
  const [config, setConfig] = useState(initialConfig)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [organizationPage, setOrganizationPage] = useState(1)
  const [paymentPage, setPaymentPage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const [review, setReview] = useState(null)
  const [lifecycleAction, setLifecycleAction] = useState(null)

  const refreshData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const results = await Promise.all([
        supabase.rpc('list_super_admin_billing_organizations'),
        supabase.rpc('list_super_admin_payment_queue'),
        supabase.rpc('list_super_admin_deletion_jobs'),
        supabase.rpc('list_super_admin_billing_audit', { p_limit: 100 }),
        supabase.rpc('get_public_billing_offers'),
      ])
      const firstError = results.find((result) => result.error)?.error
      if (firstError) throw firstError

      const [shopsResult, paymentsResult, jobsResult, auditResult, catalogResult] = results
      setOrganizations(Array.isArray(shopsResult.data) ? shopsResult.data.map((organization) => ({
        ...organization,
        plan_status: organization.effective_status,
        business_type: organization.account_type,
      })) : [])
      setPayments(Array.isArray(paymentsResult.data) ? paymentsResult.data : [])
      setDeletionJobs(Array.isArray(jobsResult.data) ? jobsResult.data : [])
      setAuditEntries(Array.isArray(auditResult.data) ? auditResult.data : [])
      const nextCatalog = catalogResult.data || null
      setCatalog(nextCatalog)
      setConfig(getEditableConfig(nextCatalog))
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to load billing controls.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void Promise.resolve().then(() => refreshData())
  }, [refreshData])

  const filteredOrganizations = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return organizations.filter((organization) => {
      const matchesSearch = !needle || [
        organization.shop_name,
        organization.business_type,
        organization.id,
      ].some((value) => String(value || '').toLowerCase().includes(needle))
      if (!matchesSearch) return false

      switch (filter) {
        case 'trial':
          return organization.plan_status === 'trial'
        case 'expiring':
          return organization.expiring_soon === true
        case 'pending':
          return organization.billing_status === 'pending_verification'
        case 'active':
          return organization.plan_status === 'active'
        case 'suspended':
          return organization.plan_status === 'suspended'
        case 'founding':
          return organization.is_founding_offer === true || organization.is_founding_offer_eligible === true
        default:
          return true
      }
    })
  }, [organizations, search, filter])

  const pagedOrganizations = useMemo(
    () => filteredOrganizations.slice((organizationPage - 1) * pageSize, organizationPage * pageSize),
    [filteredOrganizations, organizationPage],
  )
  const pagedPayments = useMemo(
    () => payments.slice((paymentPage - 1) * pageSize, paymentPage * pageSize),
    [payments, paymentPage],
  )
  const pagedAudit = useMemo(
    () => auditEntries.slice((auditPage - 1) * pageSize, auditPage * pageSize),
    [auditEntries, auditPage],
  )

  async function invokeRpc(name, args, successMessage) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { data, error: rpcError } = await supabase.rpc(name, args)
      if (rpcError) throw rpcError
      if (data === false) throw new Error('The requested billing change was not applied.')
      setNotice(successMessage)
      await refreshData()
      return true
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to complete the billing action.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function saveOfferConfig() {
    const numericKeys = [
      'founding_slots_total',
      'shop_mrp_amount',
      'shop_offer_amount',
      'showroom_mrp_amount',
      'showroom_offer_amount',
      'factory_mrp_amount',
      'factory_offer_amount',
    ]
    const values = numericKeys.map((key) => Number(config[key]))
    if (values.some((value) => !Number.isInteger(value) || value < 0)
      || values.slice(1).some((value) => value <= 0)
      || Number(config.shop_offer_amount) > Number(config.shop_mrp_amount)
      || Number(config.showroom_offer_amount) > Number(config.showroom_mrp_amount)
      || Number(config.factory_offer_amount) > Number(config.factory_mrp_amount)) {
      setError('Slots must be non-negative whole numbers; each offer price must be positive and no greater than its MRP.')
      return
    }
    const result = await invokeRpc('update_billing_offer_config', {
      p_config: {
        founding_slots_total: Number(config.founding_slots_total),
        shop_mrp_amount: Number(config.shop_mrp_amount),
        shop_founding_amount: Number(config.shop_offer_amount),
        showroom_mrp_amount: Number(config.showroom_mrp_amount),
        showroom_founding_amount: Number(config.showroom_offer_amount),
        factory_mrp_amount: Number(config.factory_mrp_amount),
        factory_founding_amount: Number(config.factory_offer_amount),
        payment_instructions: config.payment_instructions,
        support_contact: config.support_contact,
      },
    }, 'Billing offer settings saved.')
    if (result) setAuditPage(1)
  }

  async function reviewPaymentSubmission() {
    if (!review) return
    const approved = review.decision === 'approved'
    const result = await invokeRpc('review_billing_payment', {
      p_payment_id: review.payment.id,
      p_decision: approved ? 'approve' : 'reject',
      p_admin_note: review.note.trim() || null,
    }, approved ? 'Payment approved and subscription extended by 30 days.' : 'Payment rejected.')
    if (result) setReview(null)
  }

  async function runLifecycleAction() {
    if (!lifecycleAction) return
    const action = lifecycleAction
    let result = false
    if (action.type === 'extend') {
      const days = Number(action.days)
      if (!Number.isInteger(days) || days < 1 || days > 90) {
        setError('Enter a trial extension between 1 and 90 days.')
        return
      }
      result = await invokeRpc('extend_shop_trial', {
        p_shop_id: action.organization.id,
        p_days: days,
        p_reason: action.reason.trim() || null,
      }, `Trial extended by ${days} days.`)
    } else if (action.type === 'suspend') {
      if (action.reason.trim().length < 3) {
        setError('Enter a suspension reason of at least 3 characters.')
        return
      }
      result = await invokeRpc('suspend_shop', {
        p_shop_id: action.organization.id,
        p_reason: action.reason.trim(),
      }, `${action.organization.shop_name} suspended.`)
    } else if (action.type === 'reactivate') {
      result = await invokeRpc('reactivate_shop', {
        p_shop_id: action.organization.id,
        p_reason: action.reason.trim() || null,
      }, `${action.organization.shop_name} reactivated.`)
    } else if (action.type === 'delete-request') {
      if (action.name.trim() !== action.organization.shop_name || action.reason.trim().length < 5) {
        setError('The organization name must match exactly, and the reason must be at least 5 characters.')
        return
      }
      result = await invokeRpc('begin_shop_permanent_deletion', {
        p_shop_id: action.organization.id,
        p_exact_name: action.name.trim(),
        p_reason: action.reason.trim(),
      }, 'Deletion is pending. Review the final confirmation before cleanup begins.')
      if (result) {
        setLifecycleAction({ ...action, type: 'delete-final', name: '' })
        return
      }
    } else if (action.type === 'delete-final') {
      if (action.name.trim() !== action.organization.shop_name) {
        setError('Re-enter the exact organization name before permanent deletion.')
        return
      }
      setBusy(true)
      setError('')
      setNotice('')
      try {
        const { data, error: invokeError } = await supabase.functions.invoke('billing-delete-organization', {
          body: {
            organization_id: action.organization.id,
            organization_name: action.name.trim(),
          },
        })
        if (invokeError) {
          throw new Error(await getFunctionErrorMessage(invokeError, 'Permanent cleanup failed; the deletion request remains available to retry.'))
        }
        if (!data?.ok || !data?.completed) throw new Error(data?.error || 'The deletion function did not confirm completion.')
        setNotice('Organization data and linked accounts were permanently deleted.')
        setLifecycleAction(null)
        await refreshData()
      } catch (caughtError) {
        setError(caughtError?.message || 'Permanent cleanup failed; the deletion job remains available to retry.')
      } finally {
        setBusy(false)
      }
      return
    }

    if (result) setLifecycleAction(null)
  }

  async function retryDeletion(job) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('billing-delete-organization', {
        body: {
          organization_id: job.organization_id,
          organization_name: job.organization_name,
        },
      })
      if (invokeError) {
        throw new Error(await getFunctionErrorMessage(invokeError, 'Cleanup retry failed.'))
      }
      if (!data?.ok || !data?.completed) throw new Error(data?.error || 'The deletion function did not confirm completion.')
      setNotice(`${job.organization_name} cleanup completed.`)
      await refreshData()
    } catch (caughtError) {
      setError(caughtError?.message || 'Cleanup retry failed.')
    } finally {
      setBusy(false)
    }
  }

  const remainingSlots = catalog ? Math.max(0, catalog.founding_slots_total - catalog.founding_slots_claimed) : 0

  return (
    <div className="space-y-6">
      {(error || notice) && (
        <div className={`flex items-start gap-3 rounded-xl border p-4 ${error ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`} role={error ? 'alert' : 'status'}>
          <Icon name={error ? 'alert' : 'check'} size={18} />
          <div className="min-w-0 flex-1 text-sm font-semibold">{error || notice}</div>
          <button type="button" className="shrink-0 text-xs font-bold underline" onClick={() => { setError(''); setNotice('') }}>Dismiss</button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-blue-700">Founding offer</p>
            <h2 className="mt-1 text-lg font-extrabold text-obsidian">Server-driven plans &amp; payment instructions</h2>
            <p className="mt-1 text-sm text-slate-600">{remainingSlots} of {catalog?.founding_slots_total ?? 10} founding slots remain. Claimed slots: {catalog?.founding_slots_claimed ?? 0}.</p>
          </div>
          <button type="button" className="btn-secondary min-h-10 px-4" disabled={loading || busy} onClick={() => void refreshData()}>
            Refresh billing
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {[
            ['Shop', 'shop'],
            ['Showroom', 'showroom'],
            ['Factory', 'factory'],
          ].map(([label, key]) => (
            <div className="rounded-xl border border-slate-200 p-4" key={key}>
              <h3 className="font-bold text-obsidian">{label}</h3>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <FormField label="MRP (₹)">
                  <input className="input min-h-10 w-full" inputMode="numeric" min="0" type="number" value={config[`${key}_mrp_amount`]} onChange={(event) => setConfig((current) => ({ ...current, [`${key}_mrp_amount`]: event.target.value }))} />
                </FormField>
                <FormField label="Offer (₹)">
                  <input className="input min-h-10 w-full" inputMode="numeric" min="0" type="number" value={config[`${key}_offer_amount`]} onChange={(event) => setConfig((current) => ({ ...current, [`${key}_offer_amount`]: event.target.value }))} />
                </FormField>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <FormField label="Founding slots total" hint="The cap applies to first-time activations; claimed slots are not released on deletion.">
            <input className="input min-h-10 w-full" inputMode="numeric" min="0" type="number" value={config.founding_slots_total} onChange={(event) => setConfig((current) => ({ ...current, founding_slots_total: event.target.value }))} />
          </FormField>
          <FormField label="Support contact" hint="Shown to owners in billing and blocked-account notices.">
            <input className="input min-h-10 w-full" maxLength={200} value={config.support_contact} onChange={(event) => setConfig((current) => ({ ...current, support_contact: event.target.value }))} />
          </FormField>
        </div>
        <div className="mt-4">
          <FormField label="UPI / bank payment instructions" hint="Public instructions only. Do not enter credentials, keys, or other secrets.">
            <textarea className="input min-h-24 w-full resize-y py-2" maxLength={2000} value={config.payment_instructions} onChange={(event) => setConfig((current) => ({ ...current, payment_instructions: event.target.value }))} />
          </FormField>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">A price update affects new submissions. Existing submitted quotes remain unchanged.</p>
          <button type="button" className="btn-primary min-h-10 px-4" disabled={busy || loading || !catalog} onClick={() => void saveOfferConfig()}>Save billing settings</button>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5 sm:p-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-obsidian">Workspaces &amp; lifecycle</h2>
              <p className="mt-1 text-sm text-slate-600">Status changes are enforced server-side and written to the billing audit log.</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input className="input min-h-10 w-full sm:min-w-56" aria-label="Search workspaces" placeholder="Search name or ID" value={search} onChange={(event) => { setSearch(event.target.value); setOrganizationPage(1) }} />
              <select className="input min-h-10 w-full" aria-label="Filter workspaces" value={filter} onChange={(event) => { setFilter(event.target.value); setOrganizationPage(1) }}>
                <option value="all">All workspaces</option>
                <option value="trial">Trial</option>
                <option value="expiring">Expiring in 3 days</option>
                <option value="pending">Pending proof</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="founding">Founding offer</option>
              </select>
            </div>
          </div>
        </div>
        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading billing records…</p>
        ) : filteredOrganizations.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No workspaces match this filter.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {pagedOrganizations.map((organization) => (
              <article className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(180px,0.8fr)_minmax(250px,1fr)] lg:items-center" key={organization.id}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-bold text-obsidian">{organization.shop_name}</h3>
                    <StatusPill status={organization.plan_status} />
                    {organization.billing_status === 'pending_verification' && <StatusPill status="pending_verification" />}
                    {organization.expiring_soon && <span className="rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900">Expiring soon</span>}
                  </div>
                  <p className="mt-1 break-all text-xs text-slate-500">{organization.id}</p>
                  <p className="mt-1 text-xs text-slate-600">{organization.business_type || 'Workspace'} · {organization.worker_count || 0} workers · {organization.account_type || 'No plan type'}</p>
                </div>
                <div className="text-sm text-slate-600">
                  <p>Trial ends: <strong className="text-slate-800">{formatDate(organization.trial_ends_at)}</strong></p>
                  <p className="mt-1">Plan ends: <strong className="text-slate-800">{formatDate(organization.current_period_end)}</strong></p>
                  <p className="mt-1">Rate: <strong className="text-slate-800">{formatCurrency(organization.monthly_amount)}/mo</strong>{organization.is_founding_offer ? ' · Founding' : ''}</p>
                </div>
                <div className="flex flex-wrap gap-2 lg:justify-end">
                  {!organization.plan_activated_at && organization.plan_status !== 'suspended' && organization.plan_status !== 'pending_delete' && (
                    <ActionButton onClick={() => { setError(''); setLifecycleAction({ type: 'extend', organization, days: '10', reason: '' }) }}>Extend trial</ActionButton>
                  )}
                  {organization.plan_status !== 'suspended' && organization.plan_status !== 'pending_delete' && (
                    <ActionButton danger onClick={() => { setError(''); setLifecycleAction({ type: 'suspend', organization, reason: '' }) }}>Suspend</ActionButton>
                  )}
                  {organization.plan_status === 'suspended' && (
                    <ActionButton onClick={() => { setError(''); setLifecycleAction({ type: 'reactivate', organization, reason: '' }) }}>Reactivate</ActionButton>
                  )}
                  {organization.plan_status === 'pending_delete' && (
                    <ActionButton danger onClick={() => { setError(''); setLifecycleAction({ type: 'delete-final', organization, name: '', reason: '' }) }}>Confirm cleanup</ActionButton>
                  )}
                  {organization.plan_status !== 'pending_delete' && (
                    <ActionButton danger onClick={() => { setError(''); setLifecycleAction({ type: 'delete-request', organization, name: '', reason: '' }) }}>Permanent delete…</ActionButton>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        {filteredOrganizations.length > pageSize && (
          <div className="border-t border-slate-100 px-5 py-3">
            <ListPagination page={organizationPage} pageSize={pageSize} total={filteredOrganizations.length} onPageChange={setOrganizationPage} label="workspaces" />
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5 sm:p-6">
          <h2 className="text-lg font-extrabold text-obsidian">Billing queue</h2>
          <p className="mt-1 text-sm text-slate-600">Verify UTR references and proof before approving a fixed 30-day extension.</p>
        </div>
        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading payment submissions…</p>
        ) : payments.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No payment submissions are waiting for review.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {pagedPayments.map((payment) => (
              <article className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(200px,0.8fr)_auto] lg:items-center" key={payment.id}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-obsidian">{payment.organization_name || 'Workspace'}</h3>
                    <StatusPill status={payment.status || 'pending'} />
                  </div>
                  <p className="mt-1 break-all text-xs text-slate-500">UTR: {payment.utr_reference} · {formatDate(payment.payment_date)}</p>
                  <p className="mt-1 text-xs text-slate-500">{payment.plan_tier} plan · {payment.is_founding_rate ? 'Founding rate' : 'Standard rate'} · Submitted {formatDate(payment.created_at, true)}</p>
                  {payment.proof_url && <a className="mt-2 inline-flex text-sm font-bold text-blue-700 underline" href={payment.proof_url} rel="noreferrer" target="_blank">Open payment proof</a>}
                </div>
                <div>
                  <p className="text-xl font-extrabold text-obsidian">{formatCurrency(payment.quoted_amount)}</p>
                  <p className="text-xs text-slate-500">Quoted monthly amount</p>
                </div>
                {(payment.status || 'pending') === 'pending' ? (
                  <div className="flex flex-wrap gap-2 lg:justify-end">
                    <ActionButton onClick={() => { setError(''); setReview({ payment, decision: 'approved', note: '' }) }}>Approve +30 days</ActionButton>
                    <ActionButton danger onClick={() => { setError(''); setReview({ payment, decision: 'rejected', note: '' }) }}>Reject</ActionButton>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 lg:text-right">{payment.admin_note || 'Reviewed'}</p>
                )}
              </article>
            ))}
          </div>
        )}
        {payments.length > pageSize && (
          <div className="border-t border-slate-100 px-5 py-3">
            <ListPagination page={paymentPage} pageSize={pageSize} total={payments.length} onPageChange={setPaymentPage} label="payments" />
          </div>
        )}
      </section>

      {deletionJobs.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-red-200 bg-white shadow-sm">
          <div className="border-b border-red-100 p-5 sm:p-6">
            <h2 className="text-lg font-extrabold text-red-900">Deletion cleanup jobs</h2>
            <p className="mt-1 text-sm text-slate-600">Retry jobs remain blocked until the server confirms cleanup is complete.</p>
          </div>
          <div className="divide-y divide-slate-100">
            {deletionJobs.map((job) => (
              <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between" key={job.organization_id}>
                <div className="min-w-0">
                  <p className="font-bold text-obsidian">{job.organization_name}</p>
                  <p className="mt-1 text-sm text-slate-600">{job.reason}</p>
                  <p className="mt-1 text-xs text-slate-500">Updated {formatDate(job.updated_at, true)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusPill status={job.status} />
                  <ActionButton danger disabled={busy} onClick={() => void retryDeletion(job)}>Retry cleanup</ActionButton>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5 sm:p-6">
          <h2 className="text-lg font-extrabold text-obsidian">Billing audit</h2>
          <p className="mt-1 text-sm text-slate-600">Recent subscription, payment, and lifecycle actions.</p>
        </div>
        {pagedAudit.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No billing events recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {pagedAudit.map((entry) => (
              <article className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between" key={entry.id}>
                <div className="min-w-0">
                  <p className="font-bold text-obsidian">{entry.organization_name || 'Deleted workspace'} · {entry.action.replaceAll('_', ' ')}</p>
                  <p className="mt-1 text-xs text-slate-500">{formatDate(entry.created_at, true)}{entry.metadata?.reason ? ` · ${entry.metadata.reason}` : ''}</p>
                </div>
                <p className="break-all text-xs text-slate-500">Admin {entry.actor_user_id || 'system'}</p>
              </article>
            ))}
          </div>
        )}
        {auditEntries.length > pageSize && (
          <div className="border-t border-slate-100 px-5 py-3">
            <ListPagination page={auditPage} pageSize={pageSize} total={auditEntries.length} onPageChange={setAuditPage} label="audit entries" />
          </div>
        )}
      </section>

      {review && (
        <AdminActionModal
          title={review.decision === 'approved' ? 'Approve payment' : 'Reject payment'}
          confirmLabel={review.decision === 'approved' ? 'Approve +30 days' : 'Reject payment'}
          tone={review.decision === 'approved' ? 'primary' : 'danger'}
          busy={busy}
          onConfirm={() => void reviewPaymentSubmission()}
          onClose={() => { if (!busy) setReview(null) }}
        >
          <p className="text-sm leading-6 text-slate-600">
            {review.decision === 'approved'
              ? `Confirm ${formatCurrency(review.payment.quoted_amount)} for ${review.payment.organization_name}. This activates the approved server-validated rate and extends access by 30 days.`
              : `Reject the submitted UTR for ${review.payment.organization_name}. Add a clear reason so the owner can correct it.`}
          </p>
          <FormField label={review.decision === 'approved' ? 'Admin note (optional)' : 'Rejection reason'}>
            <textarea className="input min-h-20 w-full resize-y py-2" maxLength={500} value={review.note} onChange={(event) => setReview((current) => ({ ...current, note: event.target.value }))} />
          </FormField>
        </AdminActionModal>
      )}

      {lifecycleAction && (
        <AdminActionModal
          title={{
            extend: 'Extend trial',
            suspend: 'Suspend workspace',
            reactivate: 'Reactivate workspace',
            'delete-request': 'Step 1 of 2 — Request permanent deletion',
            'delete-final': 'Step 2 of 2 — Permanently delete workspace data',
          }[lifecycleAction.type]}
          confirmLabel={{
            extend: 'Extend trial',
            suspend: 'Suspend now',
            reactivate: 'Reactivate',
            'delete-request': 'Mark pending delete',
            'delete-final': 'Permanently delete',
          }[lifecycleAction.type]}
          tone={lifecycleAction.type === 'suspend' || lifecycleAction.type.startsWith('delete') ? 'danger' : 'primary'}
          busy={busy}
          onConfirm={() => void runLifecycleAction()}
          onClose={() => { if (!busy) setLifecycleAction(null) }}
        >
          <p className="text-sm leading-6 text-slate-600">
            Workspace: <strong className="text-slate-900">{lifecycleAction.organization.shop_name}</strong>
            {lifecycleAction.type === 'suspend' && ' Access to the workspace will be blocked immediately.'}
            {lifecycleAction.type === 'reactivate' && ' This removes the suspension; the subscription must still be within its valid period.'}
            {lifecycleAction.type === 'delete-request' && ' This first step immediately blocks access and records a deletion snapshot. Nothing is permanently removed until the second confirmation.'}
            {lifecycleAction.type === 'delete-final' && ' This permanently removes workspace data and linked auth users; the minimal compliance audit snapshot is preserved.'}
          </p>
          {lifecycleAction.type === 'extend' && (
            <FormField label="Days to add" hint="Choose 1 to 90 days.">
              <input className="input min-h-10 w-full" inputMode="numeric" min="1" max="90" type="number" value={lifecycleAction.days} onChange={(event) => setLifecycleAction((current) => ({ ...current, days: event.target.value }))} />
            </FormField>
          )}
          {['extend', 'suspend', 'reactivate', 'delete-request'].includes(lifecycleAction.type) && (
            <FormField label={lifecycleAction.type === 'suspend' ? 'Required suspension reason' : lifecycleAction.type.startsWith('delete') ? 'Required reason' : 'Admin note (optional)'}>
              <textarea className="input min-h-20 w-full resize-y py-2" maxLength={500} value={lifecycleAction.reason} onChange={(event) => setLifecycleAction((current) => ({ ...current, reason: event.target.value }))} />
            </FormField>
          )}
          {lifecycleAction.type.startsWith('delete') && (
            <FormField label="Type the exact organization name">
              <input className="input min-h-10 w-full" autoComplete="off" value={lifecycleAction.name} onChange={(event) => setLifecycleAction((current) => ({ ...current, name: event.target.value }))} />
            </FormField>
          )}
        </AdminActionModal>
      )}
    </div>
  )
}
