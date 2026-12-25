import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth'
import CodexLogo from '../../components/brand/CodexLogo'
import Icon from '../../components/ui/Icon'
import ListPagination from '../../components/ui/ListPagination'
import SelectField from '../../components/ui/SelectField'
import RecoveryFactorSettings from './RecoveryFactorSettings'
import SuperAdminBilling from './SuperAdminBilling'
import SuperAdminPaymentStatements from './SuperAdminPaymentStatements'
import StatusModal from '../../components/ui/StatusModal'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { paginateItems } from '../../utils/listFilters'
import {
  filterSuperAdminAuditEntries,
  filterWorkspaces,
  getWorkspaceMetricRows,
  getWorkspaceMetrics,
} from '../../utils/superAdminDashboard'

const listPageSize = 10

const navigation = [
  { id: 'overview', label: 'Overview', icon: 'dashboard' },
  { id: 'workspaces', label: 'Workspaces', icon: 'store' },
  { id: 'billing', label: 'Billing & lifecycle', icon: 'wallet' },
  { id: 'payment-statements', label: 'Payment statements', icon: 'download' },
  { id: 'activity', label: 'Audit log', icon: 'clock' },
  { id: 'security', label: 'Security & recovery', icon: 'shield' },
]

const sectionInfo = {
  overview: ['Platform overview', 'A high-level view of TallyGo workspaces and access.'],
  workspaces: ['Workspaces', 'Review workspace access and manage trial status.'],
  billing: ['Billing & lifecycle', 'Review UTR submissions and manage workspace subscription access.'],
  'payment-statements': ['Payment statements', 'Review and download organisation payment history.'],
  activity: ['Audit log', 'A record of Super Admin workspace access changes.'],
  security: ['Security & recovery', 'Manage recovery factors for your Super Admin account.'],
}

function formatDate(value, withTime = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-IN', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date)
}

function formatStatus(status) {
  const labels = {
    pending_verification: 'Pending approval',
    pending_delete: 'Deletion pending',
  }
  return labels[status] || (status ? `${status.charAt(0).toUpperCase()}${status.slice(1)}` : 'Unknown')
}

function StatusBadge({ status }) {
  const classes = {
    active: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    trial: 'border-blue-200 bg-blue-50 text-blue-700',
    pending_verification: 'border-amber-200 bg-amber-50 text-amber-800',
    expired: 'border-orange-200 bg-orange-50 text-orange-800',
    suspended: 'border-red-200 bg-red-50 text-red-700',
    pending_delete: 'border-red-300 bg-red-100 text-red-900',
  }
  return (
    <span className={`inline-flex min-h-7 items-center rounded-full border px-3 text-xs font-bold ${classes[status] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>
      {formatStatus(status)}
    </span>
  )
}

function MetricCard({ label, value, detail, icon, tone = 'blue', onClick }) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700 ring-blue-100',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100',
    red: 'bg-red-50 text-red-700 ring-red-100',
    slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  }
  return (
    <button
      type="button"
      className="group w-full rounded-card border border-slate-200 bg-white p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:p-5"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={`${label}: ${value}. View details`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500 group-hover:text-blue-800">{label}</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-obsidian sm:text-3xl">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{detail}</p>
        </div>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1 ${tones[tone]}`}>
          <Icon name={icon} size={19} />
        </span>
      </div>
    </button>
  )
}

function MetricDetailsModal({ metric, rows, page, onPageChange, onClose, onSelectShop }) {
  if (!metric) return null

  const details = {
    workspaces: ['All workspaces', 'Platform access and worker totals by workspace.'],
    active: ['Active workspaces', 'Workspaces with access currently enabled.'],
    trial: ['Workspaces on trial', 'Trial workspaces and their current end dates.'],
    suspended: ['Suspended workspaces', 'Workspaces whose access is currently paused.'],
    workers: ['Workers by workspace', 'Workspace-level counts only; no individual worker records are shown.'],
    newThisWeek: ['New workspaces this week', 'Workspaces created within the last seven days.'],
  }[metric] || ['Workspace details', 'Workspace-level platform information.']

  const visibleRows = paginateItems(rows, page, listPageSize)

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-obsidian/45 p-3 backdrop-blur-sm sm:p-6" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close metric details" onClick={onClose} />
      <section className="relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-card border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="metric-details-title">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 id="metric-details-title" className="font-heading text-lg font-bold text-obsidian sm:text-xl">{details[0]}</h2>
            <p className="mt-1 text-sm text-slate-500">{details[1]}</p>
            <p className="mt-2 text-xs font-semibold text-slate-500">{rows.length} workspace{rows.length === 1 ? '' : 's'}</p>
          </div>
          <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-obsidian" onClick={onClose} aria-label="Close metric details">
            <Icon name="close" size={20} />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-5">
          {visibleRows.length ? visibleRows.map((shop) => (
            <button
              type="button"
              key={shop.id}
              className="super-admin-workspace-row flex w-full items-center justify-between gap-4 rounded-control border-b border-slate-100 px-3 py-4 text-left transition-colors hover:bg-blue-50/80 focus-visible:bg-blue-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-200"
              onClick={() => onSelectShop(shop)}
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold text-obsidian">{shop.shop_name}</span>
                <span className="mt-1 block truncate text-xs text-slate-500">{shop.business_type} · Created {formatDate(shop.created_at)}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-2">
                <StatusBadge status={shop.plan_status} />
                <span className="text-xs text-slate-500">{Number(shop.worker_count) || 0} workers</span>
              </span>
            </button>
          )) : (
            <p className="py-10 text-center text-sm text-slate-500">No workspaces match this metric.</p>
          )}
        </div>
        {rows.length > listPageSize && (
          <div className="px-5 pb-3">
            <ListPagination page={page} pageSize={listPageSize} total={rows.length} onPageChange={onPageChange} label="workspaces" />
          </div>
        )}
      </section>
    </div>
  )
}

function describeAuditEntry(entry) {
  const previous = entry.details?.old_status
  const next = entry.details?.new_status
  if (previous && next && previous !== next) {
    return `Access changed from ${formatStatus(previous)} to ${formatStatus(next)}`
  }
  if (entry.details?.old_trial_ends_at !== entry.details?.new_trial_ends_at) {
    return `Trial end set to ${formatDate(entry.details?.new_trial_ends_at)}`
  }
  return `Workspace remains ${formatStatus(next || previous)}`
}

function AuditEntry({ entry }) {
  return (
    <article className="flex flex-col gap-3 rounded-control border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700">
          <Icon name="clock" size={17} />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-obsidian">{entry.shop_name || 'Workspace no longer available'}</p>
          <p className="mt-1 text-sm text-slate-600">{describeAuditEntry(entry)}</p>
          <p className="mt-1 break-all text-xs text-slate-400">Admin {entry.actor_user_id || 'unknown'}</p>
        </div>
      </div>
      <time className="shrink-0 text-xs text-slate-500">{formatDate(entry.created_at, true)}</time>
    </article>
  )
}

export default function SuperAdminDashboard() {
  const navigate = useNavigate()
  const { session, logoutOwner } = useAuth()
  const [section, setSection] = useState('overview')
  const [paymentStatementsOpen, setPaymentStatementsOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [shops, setShops] = useState([])
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [loadError, setLoadError] = useState(isSupabaseConfigured ? '' : 'Supabase configuration is missing.')
  const [auditEntries, setAuditEntries] = useState([])
  const [auditLoading, setAuditLoading] = useState(isSupabaseConfigured)
  const [auditError, setAuditError] = useState('')
  const [auditSearch, setAuditSearch] = useState('')
  const [auditFilter, setAuditFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [workspacePage, setWorkspacePage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const [metricDetails, setMetricDetails] = useState(null)
  const [metricPage, setMetricPage] = useState(1)
  const [selectedShop, setSelectedShop] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const loadWorkspaces = useCallback(async () => {
    if (!isSupabaseConfigured) return
    try {
      const { data, error: rpcError } = await supabase.rpc('list_super_admin_billing_organizations')
      if (rpcError) throw rpcError
      if (!Array.isArray(data)) throw new Error('Workspace list returned an unexpected response.')
      setShops(data.map((shop) => ({
        ...shop,
        plan_status: shop.effective_status,
        business_type: shop.account_type,
      })))
    } catch (caughtError) {
      setLoadError(caughtError?.message || 'Unable to load platform workspaces.')
    } finally {
      setLoading(false)
    }
  }, [])

  function refreshWorkspaces() {
    setLoading(true)
    setLoadError('')
    setWorkspacePage(1)
    void loadWorkspaces()
  }

  const loadAudit = useCallback(async (limit = 50) => {
    if (!isSupabaseConfigured) return
    try {
      const { data, error: rpcError } = await supabase.rpc('list_super_admin_audit', { p_limit: limit })
      if (rpcError) throw rpcError
      setAuditEntries(Array.isArray(data) ? data : [])
      setAuditError('')
    } catch (caughtError) {
      setAuditError(caughtError?.message || 'Unable to load the Super Admin audit log.')
    } finally {
      setAuditLoading(false)
    }
  }, [])

  function refreshAudit(limit) {
    setAuditLoading(true)
    setAuditError('')
    setAuditPage(1)
    void loadAudit(limit)
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadWorkspaces())
  }, [loadWorkspaces])

  useEffect(() => {
    void Promise.resolve().then(() => loadAudit(5))
  }, [loadAudit])

  const metrics = useMemo(() => getWorkspaceMetrics(shops), [shops])
  const filteredWorkspaces = useMemo(
    () => filterWorkspaces(shops, search, statusFilter),
    [shops, search, statusFilter],
  )
  const pagedWorkspaces = useMemo(
    () => paginateItems(filteredWorkspaces, workspacePage, listPageSize),
    [filteredWorkspaces, workspacePage],
  )
  const filteredAuditEntries = useMemo(
    () => filterSuperAdminAuditEntries(auditEntries, auditSearch, auditFilter),
    [auditEntries, auditSearch, auditFilter],
  )
  const pagedAuditEntries = useMemo(
    () => paginateItems(filteredAuditEntries, auditPage, listPageSize),
    [filteredAuditEntries, auditPage],
  )
  const metricRows = useMemo(
    () => metricDetails ? getWorkspaceMetricRows(shops, metricDetails) : [],
    [shops, metricDetails],
  )
  const currentSection = navigation.find((item) => item.id === section) || navigation[0]
  const currentNavigationId = paymentStatementsOpen ? 'payment-statements' : section
  const [title, description] = sectionInfo[section] || sectionInfo.overview

  function showMetricDetails(metric) {
    setMetricDetails(metric)
    setMetricPage(1)
  }

  function selectMetricWorkspace(shop) {
    setMetricDetails(null)
    setSelectedShop(shop)
  }

  async function logout() {
    try {
      await logoutOwner()
      navigate('/master-control/login', { replace: true })
    } catch (caughtError) {
      setFeedback({
        type: 'error',
        title: 'Logout failed',
        message: caughtError?.message || 'Unable to logout.',
      })
    }
  }

  function navigateTo(nextSection) {
    setSection(nextSection)
    setMobileNavOpen(false)
    setSelectedShop(null)
    if (nextSection === 'overview') refreshAudit(5)
    if (nextSection === 'activity') refreshAudit(100)
  }

  return (
    <main className="min-h-screen bg-canvas">
      {mobileNavOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-obsidian/40 lg:hidden"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-2rem))] flex-col border-r border-slate-200 bg-[var(--sidebar-surface)] p-3 shadow-xl transition-transform lg:translate-x-0 ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full'} ${sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-64'}`}
      >
        <div className="relative mb-4 flex min-h-32 flex-col items-center justify-center px-2 py-4">
          <div className={`flex min-w-0 flex-col items-center text-center ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
            <CodexLogo compact />
            <div className="mt-1 min-w-0">
              <p className="truncate font-heading text-base font-bold text-obsidian">Master Control</p>
              <p className="mt-0.5 truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">TallyGo Platform</p>
            </div>
          </div>
          {sidebarCollapsed && (
            <div className="hidden max-w-full items-center justify-center lg:flex">
              <CodexLogo compact />
            </div>
          )}
          <button
            type="button"
            className={`absolute top-2 hidden h-9 w-9 shrink-0 place-items-center rounded-control text-slate-600 transition hover:bg-cobalt/10 hover:text-cobalt lg:grid ${sidebarCollapsed ? 'left-1/2 ml-[-18px]' : 'right-1'}`}
            onClick={() => setSidebarCollapsed((value) => !value)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name="sidebar" size={19} />
          </button>
          <button
            type="button"
            className="absolute right-1 top-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-200 lg:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="rounded-control border border-blue-100 bg-blue-50 px-3 py-3">
          <p className={`text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>Restricted access</p>
          <p className={`mt-1 text-xs leading-5 text-blue-900 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>Platform operations · MFA protected</p>
          {sidebarCollapsed && <span className="hidden text-center text-xs font-bold text-blue-800 lg:block">MFA</span>}
        </div>

        <div className="relative mt-5">
          <span
            className={`owner-sidebar-indicator ${sidebarCollapsed ? 'lg:hidden' : ''}`}
            aria-hidden="true"
            style={{ transform: `translateY(${Math.max(navigation.findIndex((item) => item.id === currentNavigationId), 0) * 48}px)` }}
          />
          <nav className="space-y-1" aria-label="Super Admin sections">
            {navigation.map((item, index) => (
              <button
                type="button"
                key={item.id}
                onClick={() => {
                  if (item.id === 'payment-statements') {
                    setPaymentStatementsOpen(true)
                    setMobileNavOpen(false)
                    setSelectedShop(null)
                  } else {
                    navigateTo(item.id)
                  }
                }}
                aria-current={currentNavigationId === item.id ? 'page' : undefined}
                aria-haspopup={item.id === 'payment-statements' ? 'dialog' : undefined}
                aria-expanded={item.id === 'payment-statements' ? paymentStatementsOpen : undefined}
                title={sidebarCollapsed ? item.label : undefined}
                style={{ '--item-index': index }}
                className={`owner-sidebar-nav-button relative z-[1] flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold transition-colors ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''} ${currentNavigationId === item.id ? 'bg-transparent text-cobalt' : 'bg-transparent text-slate-600 hover:bg-slate-50 hover:text-obsidian'}`}
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-current transition-all duration-300 ${currentNavigationId === item.id ? 'owner-sidebar-icon-active bg-cobalt text-white' : ''}`}>
                  <Icon name={item.icon} size={18} />
                </span>
                <span className={sidebarCollapsed ? 'lg:hidden' : ''}>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className={`mt-auto rounded-control bg-obsidian p-3 text-white ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
          <p className="font-heading text-sm font-bold">TallyGo</p>
          <p className="mt-1 text-xs text-slate-300">Attendance &amp; Payroll</p>
          <p className="mt-3 text-[10px] leading-4 text-slate-400">Manage platform access with care. Tenant changes are recorded.</p>
        </div>
      </aside>

      <div className={`min-h-screen min-w-0 transition-[margin] ${sidebarCollapsed ? 'lg:ml-[76px]' : 'lg:ml-64'}`}>
        <header className="owner-dashboard-header sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-control border border-slate-200 bg-white text-slate-600 lg:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
            >
              <Icon name="sidebar" size={19} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-obsidian">{currentSection.label}</p>
              <p className="hidden truncate text-xs text-slate-500 sm:block">TallyGo · Platform administration</p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="hidden max-w-48 truncate rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 md:inline-flex">
              <Icon name="shield" size={15} className="mr-1.5" /> MFA verified
            </span>
            <span className="hidden max-w-48 truncate text-xs font-medium text-slate-600 xl:block">{session?.user?.email}</span>
            <button type="button" className="btn-secondary min-h-10 shrink-0 px-3 sm:px-4" onClick={logout} aria-label="Logout">
              <Icon name="logout" size={17} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1440px] px-3 pb-10 pt-5 sm:px-6 sm:pt-7 xl:px-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Master Control</p>
              <h1 className="mt-1 font-heading text-2xl font-bold tracking-tight text-obsidian sm:text-3xl">{title}</h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">{description}</p>
            </div>
            {section === 'workspaces' && (
              <button type="button" className="btn-secondary h-9 min-h-9 shrink-0 px-3 text-sm" onClick={refreshWorkspaces} disabled={loading}>
                <Icon name="clock" size={17} />
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            )}
          </div>

          {loadError && (
            <div className="mb-5 flex flex-col gap-3 rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between" role="alert">
              <p>{loadError}</p>
              <button type="button" className="shrink-0 font-bold underline" onClick={refreshWorkspaces}>Try again</button>
            </div>
          )}

          {section === 'overview' && (
            <section className="space-y-6">
              {loading ? (
                <div className="rounded-card border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading platform overview…</div>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
                    <MetricCard label="Workspaces" value={metrics.total.toLocaleString('en-IN')} detail="Across TallyGo" icon="store" onClick={() => showMetricDetails('workspaces')} />
                    <MetricCard label="Active" value={metrics.active.toLocaleString('en-IN')} detail="Access enabled" icon="activate" tone="green" onClick={() => showMetricDetails('active')} />
                    <MetricCard label="On trial" value={metrics.trial.toLocaleString('en-IN')} detail="Trial access" icon="clock" tone="amber" onClick={() => showMetricDetails('trial')} />
                    <MetricCard label="Suspended" value={metrics.suspended.toLocaleString('en-IN')} detail="Access paused" icon="shield" tone="red" onClick={() => showMetricDetails('suspended')} />
                    <MetricCard label="Workers" value={metrics.workers.toLocaleString('en-IN')} detail="Across all workspaces" icon="users" tone="slate" onClick={() => showMetricDetails('workers')} />
                    <MetricCard label="New this week" value={metrics.newThisWeek.toLocaleString('en-IN')} detail="Created in last 7 days" icon="calendar" onClick={() => showMetricDetails('newThisWeek')} />
                  </div>

                  <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
                    <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-5">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div>
                          <h2 className="font-heading text-lg font-bold text-obsidian">Recently added workspaces</h2>
                          <p className="mt-1 text-xs text-slate-500">Latest registered businesses</p>
                        </div>
                        <button type="button" className="text-sm font-bold text-blue-700 hover:text-blue-900" onClick={() => navigateTo('workspaces')}>View all</button>
                      </div>
                      {loading ? (
                        <p className="py-6 text-sm text-slate-500">Loading workspaces…</p>
                      ) : shops.length ? (
                        <div className="divide-y divide-slate-100">
                          {[...shops].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5).map((shop) => (
                            <button
                              type="button"
                              key={shop.id}
                              className="super-admin-workspace-row flex w-full items-center justify-between gap-3 rounded-control px-3 py-3 text-left transition-colors hover:bg-blue-50/80 focus-visible:bg-blue-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-200"
                              onClick={() => setSelectedShop(shop)}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-obsidian">{shop.shop_name}</span>
                                <span className="mt-1 block text-xs text-slate-500">{shop.business_type} · {Number(shop.worker_count) || 0} workers</span>
                              </span>
                              <span className="flex shrink-0 flex-col items-end gap-1">
                                <StatusBadge status={shop.plan_status} />
                                <span className="text-[11px] text-slate-400">{formatDate(shop.created_at)}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="rounded-control bg-slate-50 p-4 text-sm text-slate-500">No workspaces have been registered yet.</p>
                      )}
                    </section>

                    <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-5">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div>
                          <h2 className="font-heading text-lg font-bold text-obsidian">Recent admin activity</h2>
                          <p className="mt-1 text-xs text-slate-500">Workspace access changes</p>
                        </div>
                        <button type="button" className="text-sm font-bold text-blue-700 hover:text-blue-900" onClick={() => navigateTo('activity')}>Audit log</button>
                      </div>
                      {auditLoading ? (
                        <p className="py-5 text-sm text-slate-500">Loading activity…</p>
                      ) : auditError ? (
                        <div className="rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                          <p className="font-semibold">Audit log unavailable</p>
                          <p className="mt-1 break-words">{auditError}</p>
                          <p className="mt-2 text-xs">
                            Verify the audit migration was applied to this Supabase project. If it was, reload the PostgREST schema cache, then retry.
                          </p>
                          <button
                            type="button"
                            className="mt-2 min-h-9 font-bold underline"
                            onClick={() => refreshAudit(5)}
                            disabled={auditLoading}
                          >
                            Retry audit log
                          </button>
                        </div>
                      ) : auditEntries.length ? (
                        <div className="space-y-3">
                          {auditEntries.slice(0, 5).map((entry) => (
                            <div key={entry.id} className="border-l-2 border-blue-200 pl-3">
                              <p className="truncate text-sm font-semibold text-obsidian">{entry.shop_name || 'Workspace'}</p>
                              <p className="mt-1 text-xs text-slate-600">{describeAuditEntry(entry)}</p>
                              <p className="mt-1 text-[11px] text-slate-400">{formatDate(entry.created_at, true)}</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="rounded-control bg-slate-50 p-4 text-sm text-slate-500">No workspace changes recorded yet.</p>
                      )}
                    </section>
                  </div>
                </>
              )}
            </section>
          )}

          {section === 'workspaces' && (
            <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-5">
              <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h2 className="font-heading text-lg font-bold text-obsidian">All workspaces</h2>
                  <p className="mt-1 text-sm text-slate-500">{filteredWorkspaces.length} of {shops.length} workspaces</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-[minmax(14rem,1fr)_12rem] lg:w-[min(100%,36rem)]">
                  <label className="sr-only" htmlFor="workspace-search">Search workspaces</label>
                  <input
                    id="workspace-search"
                    className="field-input min-h-11"
                    type="search"
                    value={search}
                    onChange={(event) => { setSearch(event.target.value); setWorkspacePage(1) }}
                    placeholder="Search name, type, or owner ID"
                  />
                  <label className="sr-only" htmlFor="workspace-status">Filter by access status</label>
                  <SelectField id="workspace-status" className="field-input min-h-11" aria-label="Filter by access status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setWorkspacePage(1) }}>
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="pending_verification">Pending approval</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                    <option value="pending_delete">Deletion pending</option>
                  </SelectField>
                </div>
              </div>
              {loading ? (
                <p className="py-12 text-center text-sm text-slate-500">Loading workspaces…</p>
              ) : filteredWorkspaces.length ? (
                <>
                  <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                          <th className="px-3 py-3 font-semibold">Workspace</th>
                          <th className="px-3 py-3 font-semibold">Owner ID</th>
                          <th className="px-3 py-3 font-semibold">Workers</th>
                          <th className="px-3 py-3 font-semibold">Access</th>
                          <th className="px-3 py-3 font-semibold">Trial end</th>
                          <th className="px-3 py-3 font-semibold">Created</th>
                          <th className="px-3 py-3 text-right font-semibold">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedWorkspaces.map((shop) => (
                          <tr key={shop.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                            <td className="px-3 py-4">
                              <p className="font-semibold text-obsidian">{shop.shop_name}</p>
                              <p className="mt-1 text-xs text-slate-500">{shop.business_type}</p>
                            </td>
                            <td className="max-w-40 truncate px-3 py-4 font-mono text-xs text-slate-500" title={shop.owner_id}>{shop.owner_id}</td>
                            <td className="px-3 py-4 tabular-nums text-slate-700">{Number(shop.worker_count) || 0}</td>
                            <td className="px-3 py-4"><StatusBadge status={shop.plan_status} /></td>
                            <td className="px-3 py-4 text-slate-600">{formatDate(shop.trial_ends_at)}</td>
                            <td className="px-3 py-4 text-slate-600">{formatDate(shop.created_at)}</td>
                            <td className="px-3 py-4 text-right">
                              <button type="button" className="min-h-9 rounded-control px-3 text-sm font-bold text-blue-700 hover:bg-blue-50" onClick={() => setSelectedShop(shop)}>Manage</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="space-y-3 lg:hidden">
                    {pagedWorkspaces.map((shop) => (
                      <article key={shop.id} className="rounded-control border border-slate-200 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="truncate font-semibold text-obsidian">{shop.shop_name}</h3>
                            <p className="mt-1 text-xs text-slate-500">{shop.business_type}</p>
                          </div>
                          <StatusBadge status={shop.plan_status} />
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                          <div><p className="text-slate-400">Workers</p><p className="mt-1 font-semibold text-slate-700">{Number(shop.worker_count) || 0}</p></div>
                          <div><p className="text-slate-400">Trial end</p><p className="mt-1 font-semibold text-slate-700">{formatDate(shop.trial_ends_at)}</p></div>
                          <div className="col-span-2 min-w-0"><p className="text-slate-400">Owner ID</p><p className="mt-1 break-all font-mono text-[11px] text-slate-700">{shop.owner_id}</p></div>
                        </div>
                        <button type="button" className="btn-secondary mt-4 min-h-10 w-full px-3 text-sm" onClick={() => setSelectedShop(shop)}>View workspace details</button>
                      </article>
                    ))}
                  </div>
                  <ListPagination page={workspacePage} pageSize={listPageSize} total={filteredWorkspaces.length} onPageChange={setWorkspacePage} label="workspaces" />
                </>
              ) : (
                <div className="rounded-control bg-slate-50 px-4 py-10 text-center">
                  <p className="font-semibold text-slate-700">No matching workspaces</p>
                  <p className="mt-1 text-sm text-slate-500">Try another search or status filter.</p>
                </div>
              )}
            </section>
          )}

          {section === 'activity' && (
            <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-5">
              <div className="mb-5 flex flex-col gap-3">
                <div>
                  <h2 className="font-heading text-lg font-bold text-obsidian">Workspace status history</h2>
                  <p className="mt-1 text-sm text-slate-500">Search and filter the latest 100 status and trial changes.</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                  <input
                    className="field-input min-h-10"
                    aria-label="Search audit history"
                    placeholder="Search workspace, status, or admin"
                    value={auditSearch}
                    onChange={(event) => { setAuditSearch(event.target.value); setAuditPage(1) }}
                  />
                  <SelectField
                    className="field-input min-h-10"
                    aria-label="Filter audit history"
                    value={auditFilter}
                    onChange={(event) => { setAuditFilter(event.target.value); setAuditPage(1) }}
                  >
                    <option value="all">All changes</option>
                    <option value="status">Access changes</option>
                    <option value="trial">Trial changes</option>
                  </SelectField>
                  <button type="button" className="btn-secondary h-9 min-h-9 px-3 text-sm" onClick={() => refreshAudit(100)} disabled={auditLoading}>
                    {auditLoading ? 'Refreshing…' : 'Refresh'}
                  </button>
                </div>
                {!auditLoading && !auditError && (
                  <p className="text-xs text-slate-500">Showing {filteredAuditEntries.length} of {auditEntries.length} loaded events.</p>
                )}
              </div>
              {auditLoading ? (
                <p className="py-12 text-center text-sm text-slate-500">Loading audit history…</p>
              ) : auditError ? (
                <div className="rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
                  <p className="font-semibold">Audit history is unavailable.</p>
                  <p className="mt-1">{auditError}</p>
                  <p className="mt-2 text-xs">
                    Verify migration 202612230001_super_admin_audit_log.sql was applied to this Supabase project. If the function exists, run <code>NOTIFY pgrst, 'reload schema';</code> in the Supabase SQL Editor, then refresh.
                  </p>
                </div>
              ) : filteredAuditEntries.length ? (
                <>
                  <div className="space-y-3">
                    {pagedAuditEntries.map((entry) => <AuditEntry key={entry.id} entry={entry} />)}
                  </div>
                  {filteredAuditEntries.length > listPageSize && (
                    <ListPagination page={auditPage} pageSize={listPageSize} total={filteredAuditEntries.length} onPageChange={setAuditPage} label="audit entries" />
                  )}
                </>
              ) : auditEntries.length ? (
                <p className="rounded-control bg-slate-50 p-6 text-center text-sm text-slate-500">No audit entries match this search or filter.</p>
              ) : (
                <p className="rounded-control bg-slate-50 p-6 text-center text-sm text-slate-500">No changes have been recorded yet.</p>
              )}
            </section>
          )}

          {section === 'billing' && <SuperAdminBilling />}

          {section === 'security' && (
            <div className="space-y-4">
              <div className="rounded-control border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-900">
                These settings manage recovery for your own Super Admin account. They do not expose tenant passwords, authenticator secrets, or backup-code values to other admins.
              </div>
              <RecoveryFactorSettings />
            </div>
          )}
        </div>
      </div>

      <MetricDetailsModal
        metric={metricDetails}
        rows={metricRows}
        page={metricPage}
        onPageChange={setMetricPage}
        onClose={() => setMetricDetails(null)}
        onSelectShop={selectMetricWorkspace}
      />

      {selectedShop && (
        <div className="fixed inset-0 z-[120] flex justify-end bg-obsidian/40 backdrop-blur-[2px]" role="presentation">
          <button type="button" className="absolute inset-0 cursor-default" aria-label="Close workspace details" onClick={() => setSelectedShop(null)} />
          <aside className="relative flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-slate-200 bg-white p-4 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="workspace-detail-title">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-5">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Workspace details</p>
                <h2 id="workspace-detail-title" className="mt-1 break-words font-heading text-xl font-bold text-obsidian sm:text-2xl">{selectedShop.shop_name}</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedShop.business_type}</p>
              </div>
              <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100" onClick={() => setSelectedShop(null)} aria-label="Close workspace details">
                <Icon name="close" size={20} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 py-5">
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Access status</p>
                <div className="mt-2"><StatusBadge status={selectedShop.plan_status} /></div>
              </div>
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Workers</p>
                <p className="mt-2 text-xl font-bold tabular-nums text-obsidian">{Number(selectedShop.worker_count) || 0}</p>
              </div>
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Created</p>
                <p className="mt-2 text-sm font-semibold text-obsidian">{formatDate(selectedShop.created_at)}</p>
              </div>
              <div className="rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Trial end</p>
                <p className="mt-2 text-sm font-semibold text-obsidian">{formatDate(selectedShop.trial_ends_at)}</p>
              </div>
              <div className="col-span-2 rounded-control bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Owner account ID</p>
                <p className="mt-2 break-all font-mono text-xs text-slate-700">{selectedShop.owner_id}</p>
              </div>
              <div className="col-span-2 rounded-control border border-amber-100 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                Owner credentials, worker PINs, individual attendance, and payroll records are intentionally not available in this platform view.
              </div>
            </div>
            <div className="mt-auto border-t border-slate-100 pt-5">
              <p className="text-sm leading-6 text-slate-600">Subscription approvals, trial extensions, suspension, and permanent deletion are managed in Billing &amp; lifecycle.</p>
              <button type="button" className="btn-primary mt-3 min-h-10 px-4" onClick={() => navigateTo('billing')}>
                Open billing controls
              </button>
            </div>
          </aside>
        </div>
      )}

      {paymentStatementsOpen && (
        <SuperAdminPaymentStatements
          organizations={shops}
          organizationsLoading={loading}
          organizationsError={loadError}
          onClose={() => setPaymentStatementsOpen(false)}
        />
      )}

      <StatusModal
        open={Boolean(feedback)}
        type={feedback?.type || 'error'}
        title={feedback?.title}
        message={feedback?.message}
        onClose={() => setFeedback(null)}
        actionLabel="Close"
      />
    </main>
  )
}
