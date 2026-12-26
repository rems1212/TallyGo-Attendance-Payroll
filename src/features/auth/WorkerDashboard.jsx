import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/ui/Icon'
import DashboardSidebarBrand from '../../components/brand/DashboardSidebarBrand'
import StatusModal from '../../components/ui/StatusModal'
import AmountRangeFilter from '../../components/ui/AmountRangeFilter'
import ListPagination from '../../components/ui/ListPagination'
import SelectField from '../../components/ui/SelectField'
import { DatePicker as ProfessionalDatePicker, MonthPicker as ProfessionalMonthPicker } from '../../components/ui/ProfessionalCalendar'
import { supabase } from '../../lib/supabase'
import { getIndiaDate } from '../../utils/date'
import {
  calculateWorkedMinutes,
  calculateWorkerSalaryLedger,
  formatDuration,
} from '../../utils/payroll'
import {
  OFFLINE_QUEUE_READ_ERROR_MESSAGE,
  OfflineQueueReadError,
  readOfflineQueue,
} from '../../utils/offlineQueue'
import { syncOfflineAttendance } from '../../utils/syncOfflineQueue'
import { matchesAmountRange, paginateItems } from '../../utils/listFilters'

const navigation = [
  { id: 'today', label: 'Today', icon: 'clock' },
  { id: 'attendance', label: 'Calendar & Attendance', shortLabel: 'Calendar', icon: 'calendar' },
  { id: 'money', label: 'Money, Advances & Payouts', shortLabel: 'Money', icon: 'wallet' },
  { id: 'profile', label: 'Profile & Shift Rules', shortLabel: 'Profile', icon: 'profile' },
]
export default function WorkerDashboard({
  worker,
  shop = {},
  attendance_records = [],
  advance_records = [],
  payout_records = [],
  holiday_records = [],
  today_attendance = null,
  camera_required = false,
}) {
  const navigate = useNavigate()
  const contentRef = useRef(null)
  const sectionStorageKey = `tallygo_worker_last_section_${worker.worker_id}`
  const currentDate = getIndiaDate()
  const currentMonth = currentDate.slice(0, 7)
  const [activeSection, setActiveSection] = useState(() => {
    const savedSection = localStorage.getItem(sectionStorageKey)
    return navigation.some(({ id }) => id === savedSection) ? savedSection : 'today'
  })
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [selectedMonth, setSelectedMonth] = useState(currentMonth)
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(currentDate)
  const [attendanceDateFilter, setAttendanceDateFilter] = useState(currentDate)
  const [transactionDateFilter, setTransactionDateFilter] = useState(currentDate)
  const [attendanceStatus, setAttendanceStatus] = useState('all')
  const [attendanceSearch, setAttendanceSearch] = useState('')
  const [transactionSearch, setTransactionSearch] = useState('')
  const [attendanceAmountMin, setAttendanceAmountMin] = useState('')
  const [attendanceAmountMax, setAttendanceAmountMax] = useState('')
  const [transactionAmountMin, setTransactionAmountMin] = useState('')
  const [transactionAmountMax, setTransactionAmountMax] = useState('')
  const [attendancePage, setAttendancePage] = useState(1)
  const [advancePage, setAdvancePage] = useState(1)
  const [payoutPage, setPayoutPage] = useState(1)
  const [submitting, setSubmitting] = useState(false)
  const [slipBusy, setSlipBusy] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const [pageError, setPageError] = useState('')
  const [queueError, setQueueError] = useState('')
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [year, month] = selectedMonth.split('-').map(Number)
  const monthLabel = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${selectedMonth}-01T12:00:00+05:30`))
  const monthEnd = `${selectedMonth}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
  const cutoffDate = currentDate < monthEnd ? currentDate : monthEnd

  const ledger = useMemo(() => calculateWorkerSalaryLedger({
    worker: { ...worker, id: worker.worker_id },
    attendanceRecords: attendance_records,
    advances: advance_records,
    payouts: payout_records,
    holidays: holiday_records,
    salaryBasis: shop.salary_basis,
    shiftStart: shop.shift_start,
    shiftEnd: shop.shift_end,
    shiftHours: Number(shop.shift_hours || 8),
    year,
    month,
    asOfDate: currentDate,
  }), [
    worker,
    attendance_records,
    advance_records,
    payout_records,
    holiday_records,
    shop.salary_basis,
    shop.shift_start,
    shop.shift_end,
    shop.shift_hours,
    year,
    month,
    currentDate,
  ])

  const monthAttendance = useMemo(() => attendance_records.filter((item) => (
    item.att_date.slice(0, 7) === selectedMonth && item.att_date <= cutoffDate
  )), [attendance_records, selectedMonth, cutoffDate])
  const monthAdvances = useMemo(() => advance_records.filter((item) => (
    item.adv_date.slice(0, 7) === selectedMonth && item.adv_date <= cutoffDate
  )), [advance_records, selectedMonth, cutoffDate])
  const monthPayouts = useMemo(() => payout_records.filter((item) => (
    item.payout_date.slice(0, 7) === selectedMonth && item.payout_date <= cutoffDate
  )), [payout_records, selectedMonth, cutoffDate])
  const filteredAttendance = useMemo(() => {
    const query = attendanceSearch.trim().toLowerCase()
    return monthAttendance.filter((record) => {
      if (attendanceDateFilter && record.att_date !== attendanceDateFilter) return false
      if (attendanceStatus === 'missed' && !record.auto_clock_out) return false
      if (attendanceStatus !== 'all' && attendanceStatus !== 'missed' && record.status !== attendanceStatus) return false
      const dailyEarnings = Number(record.earned_amount || 0) +
        Number(record.pieces_done || 0) * Number(worker.piece_rate || 0) +
        (record.auto_clock_out ? 0 : Number(record.overtime_amt || 0))
      if (!matchesAmountRange(dailyEarnings, attendanceAmountMin, attendanceAmountMax)) return false
      if (!query) return true
      return `${record.att_date} ${record.status} ${record.auto_clock_out ? 'auto clock-out missed' : ''} ${record.check_in_time || ''} ${record.check_out_time || ''} ${dailyEarnings}`
        .toLowerCase().includes(query)
    })
  }, [monthAttendance, attendanceDateFilter, attendanceSearch, attendanceStatus, attendanceAmountMin, attendanceAmountMax, worker.piece_rate])
  const filteredAdvances = useMemo(() => filterTransactions(
    monthAdvances,
    transactionSearch,
    transactionDateFilter,
    transactionAmountMin,
    transactionAmountMax,
    (item) => `${item.adv_date} ${item.note || ''} ${item.amount}`,
  ), [monthAdvances, transactionSearch, transactionDateFilter, transactionAmountMin, transactionAmountMax])
  const filteredPayouts = useMemo(() => filterTransactions(
    monthPayouts,
    transactionSearch,
    transactionDateFilter,
    transactionAmountMin,
    transactionAmountMax,
    (item) => `${item.payout_date} ${item.note || ''} ${item.payment_mode} ${item.amount} ${item.period_start} ${item.period_end}`,
  ), [monthPayouts, transactionSearch, transactionDateFilter, transactionAmountMin, transactionAmountMax])
  const pageSize = 8
  const pagedAttendance = paginateItems(filteredAttendance, attendancePage, pageSize)
  const pagedAdvances = paginateItems(filteredAdvances, advancePage, pageSize)
  const pagedPayouts = paginateItems(filteredPayouts, payoutPage, pageSize)

  const calendar = useMemo(() => makeCalendar(year, month, monthAttendance, holiday_records, currentDate), [
    year,
    month,
    monthAttendance,
    holiday_records,
    currentDate,
  ])
  const activeCalendarDate = selectedCalendarDate.startsWith(selectedMonth)
    ? selectedCalendarDate
    : `${selectedMonth}-01`
  const selectedCalendarDay = calendar.find((day) => day?.date === activeCalendarDate) || null
  const activeSectionIndex = Math.max(0, navigation.findIndex(({ id }) => id === activeSection))

  useEffect(() => {
    localStorage.setItem(sectionStorageKey, activeSection)
  }, [sectionStorageKey, activeSection])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true
    const refreshPending = () => {
      try {
        const count = readOfflineQueue().filter((item) => item.worker_id === worker.worker_id).length
        if (active) {
          setPendingOfflineCount(count)
          setQueueError('')
        }
        return count
      } catch (caughtError) {
        if (!(caughtError instanceof OfflineQueueReadError)) throw caughtError
        if (active) {
          setPendingOfflineCount(0)
          setQueueError(OFFLINE_QUEUE_READ_ERROR_MESSAGE)
        }
        return 0
      }
    }

    async function syncQueue() {
      setOnline(navigator.onLine)
      const pending = refreshPending()
      if (!navigator.onLine) {
        setSyncNotice(pending > 0
          ? `${pending} offline check-in${pending === 1 ? '' : 's'} waiting to sync.`
          : 'You are offline. Clock-in will sync when your connection returns.')
        return
      }
      try {
        const result = await syncOfflineAttendance(worker.worker_id)
        if (!active) return
        const remaining = refreshPending()
        setPageError('')
        setSyncNotice(result.synced > 0
          ? `${result.synced} offline check-in${result.synced === 1 ? '' : 's'} synced successfully.`
          : remaining > 0
            ? `${remaining} offline check-in${remaining === 1 ? '' : 's'} waiting to sync.`
            : '')
      } catch (caughtError) {
        if (!active) return
        if (caughtError instanceof OfflineQueueReadError) {
          refreshPending()
          return
        }
        setPageError(caughtError?.message || 'Offline attendance could not be synced yet.')
      }
    }

    const handleOnline = () => { void syncQueue() }
    const handleOffline = () => {
      setOnline(false)
      const pending = refreshPending()
      setSyncNotice(pending > 0
        ? `${pending} offline check-in${pending === 1 ? '' : 's'} waiting to sync.`
        : 'You are offline. Clock-in will sync when your connection returns.')
    }

    void syncQueue()
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      active = false
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [worker.worker_id])

  function changeMonth(value) {
    if (!value || value > currentMonth) return
    setSelectedMonth(value)
    if (value === currentMonth) {
      setSelectedCalendarDate(currentDate)
      setAttendanceDateFilter(currentDate)
      setTransactionDateFilter(currentDate)
    } else {
      setSelectedCalendarDate(`${value}-01`)
      setAttendanceDateFilter('')
      setTransactionDateFilter('')
    }
    setAttendancePage(1)
    setAdvancePage(1)
    setPayoutPage(1)
  }

  function setAttendanceDate(value) {
    if (value > currentDate) return
    setAttendanceDateFilter(value)
    if (value) {
      setSelectedMonth(value.slice(0, 7))
      setSelectedCalendarDate(value)
      setTransactionDateFilter(value)
    }
    setAttendancePage(1)
    setAdvancePage(1)
    setPayoutPage(1)
  }

  function setTransactionDate(value) {
    if (value > currentDate) return
    setTransactionDateFilter(value)
    if (value) {
      setSelectedMonth(value.slice(0, 7))
      setSelectedCalendarDate(value)
      setAttendanceDateFilter(value)
    }
    setAttendancePage(1)
    setAdvancePage(1)
    setPayoutPage(1)
  }

  function selectCalendarDate(value) {
    if (value > currentDate) return
    setSelectedCalendarDate(value)
    setSelectedMonth(value.slice(0, 7))
    setAttendanceDateFilter(value)
    setTransactionDateFilter(value)
    setAttendancePage(1)
    setAdvancePage(1)
    setPayoutPage(1)
  }

  function showToday() {
    setSelectedMonth(currentMonth)
    setSelectedCalendarDate(currentDate)
    setAttendanceDateFilter(currentDate)
    setTransactionDateFilter(currentDate)
    setAttendancePage(1)
    setAdvancePage(1)
    setPayoutPage(1)
  }

  async function logout() {
    setSubmitting(true)
    const token = sessionStorage.getItem('tallygo_worker_token')
    let warning = ''
    try {
      if (token) {
        const { error } = await supabase.functions.invoke('worker-auth', {
          body: { action: 'logout' },
          headers: { Authorization: `Bearer ${token}` },
        })
        if (error) throw error
      }
    } catch (caughtError) {
      warning = caughtError?.message || 'The server session could not be revoked.'
    } finally {
      sessionStorage.removeItem('tallygo_worker_token')
      setSubmitting(false)
      navigate('/staff/login', {
        replace: true,
        state: warning ? { logoutWarning: warning } : undefined,
      })
    }
  }

  async function downloadSlip() {
    setSlipBusy(true)
    setPageError('')
    try {
      const pdf = await createWorkerSalarySlip({
        worker,
        shop,
        monthLabel,
        selectedMonth,
        cutoffDate,
        ledger,
        attendanceRecords: attendance_records,
        advanceRecords: advance_records,
        payoutRecords: payout_records,
      })
      const safeName = worker.worker_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
      pdf.save(`tallygo-salary-${safeName}-${selectedMonth}.pdf`)
    } catch (caughtError) {
      setPageError(caughtError?.message || 'Unable to create the salary statement.')
    } finally {
      setSlipBusy(false)
    }
  }

  function chooseSection(id) {
    setActiveSection(id)
    contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const todayMinutes = today_attendance
    ? Number(today_attendance.worked_minutes ?? calculateWorkedMinutes(
      today_attendance.check_in_time,
      today_attendance.check_out_time || new Date(now).toISOString(),
    ))
    : 0
  const todayHoliday = holiday_records.find((item) => item.holiday_date === currentDate)
  const todayOvertimeLabel = !today_attendance
    ? 'No overtime recorded today'
    : today_attendance.auto_clock_out
      ? '0h 0m · Auto clock-out'
      : today_attendance.check_out_time
        ? Number(today_attendance.overtime_minutes || 0) > 0
          ? `${formatDuration(today_attendance.overtime_minutes)} · ${formatMoney(today_attendance.overtime_amt)}`
          : 'No overtime recorded'
        : 'Verified and calculated at clock-out'

  return (
    <main className="worker-dashboard-shell flex h-screen flex-col overflow-hidden bg-canvas">
      <aside className={`dashboard-sidebar fixed inset-y-0 left-0 z-40 hidden bg-[var(--sidebar-surface)] shadow-[8px_0_30px_rgba(27,52,111,0.06)] transition-[width] lg:block lg:h-screen ${sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-60'}`}>
        <div className="dashboard-sidebar-content flex h-full flex-col overflow-hidden px-3 pb-3">
          <div className="dashboard-sidebar-header relative mb-4 flex min-h-14 items-center justify-center px-2 py-3">
            <div className={`relative flex min-w-0 flex-1 items-center justify-center pr-9 lg:pr-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <h1 className="w-full truncate text-center font-heading text-base font-bold text-obsidian">{worker.shop_name || 'Your Workplace'}</h1>
              <svg className="owner-sidebar-underline" viewBox="0 0 120 20" fill="none" aria-hidden="true">
                <path className="owner-sidebar-underline-path" d="M3 10C31 3 88 3 117 10" pathLength="100" />
                <path className="owner-sidebar-underline-path" d="M25 16C45 11 75 11 96 14" pathLength="100" />
              </svg>
            </div>
            <button
              type="button"
              className={`owner-sidebar-toggle absolute left-3 hidden h-9 w-9 shrink-0 place-items-center rounded-control text-slate-600 transition hover:bg-cobalt/10 hover:text-cobalt lg:grid ${sidebarCollapsed ? 'lg:left-1/2 lg:ml-[-24px]' : ''}`}
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <Icon name="sidebar" size={19} />
            </button>
          </div>
          <div className="relative">
            <span
              className="owner-sidebar-indicator"
              aria-hidden="true"
              style={{ transform: `translateY(${activeSectionIndex * 48}px)` }}
            />
            <nav className="dashboard-sidebar-nav space-y-1" aria-label="Worker sections">
              {navigation.map((item, index) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={activeSection === item.id}
                  onClick={chooseSection}
                  collapsed={sidebarCollapsed}
                  index={index}
                />
              ))}
            </nav>
          </div>
          <div className="dashboard-sidebar-footer mt-auto pt-3">
            <DashboardSidebarBrand collapsed={sidebarCollapsed} />
          </div>
        </div>
      </aside>

      <section
        ref={contentRef}
        className={`worker-dashboard-content min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-24 transition-[margin] sm:px-6 sm:pb-24 ${sidebarCollapsed ? 'lg:ml-[76px]' : 'lg:ml-60'}`}
      >
        <header className="owner-dashboard-header sticky top-0 z-50 -mx-4 mb-4 flex min-h-14 items-center justify-between gap-3 px-4 py-3 sm:-mx-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-cobalt/10 text-cobalt">
              <Icon name="calculator" size={20} />
            </span>
            <h1 className="min-w-0 break-words font-heading text-sm font-bold text-obsidian sm:text-base">
              TallyGo <span className="font-medium text-slate-600">- Attendance &amp; Payroll</span>
            </h1>
          </div>
          <button
            type="button"
            className="btn-secondary owner-header-logout h-10 w-10 min-h-10 shrink-0 justify-center px-0 sm:w-auto sm:px-4"
            onClick={logout}
            disabled={submitting}
            aria-label={submitting ? 'Logging out' : 'Logout'}
            title={submitting ? 'Logging out' : 'Logout'}
          >
            <Icon name="logout" size={18} />
            <span className="hidden sm:inline">{submitting ? 'Logging out...' : 'Logout'}</span>
          </button>
        </header>

        {queueError && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
            <p>{queueError}</p>
            <button type="button" className="shrink-0 font-bold underline" onClick={() => setQueueError('')}>Dismiss</button>
          </div>
        )}

          {activeSection === 'today' && (
            <TodaySection
              worker={worker}
              attendance={today_attendance}
              cameraRequired={camera_required}
              holiday={todayHoliday}
              todayMinutes={todayMinutes}
              overtimeLabel={todayOvertimeLabel}
              monthLabel={monthLabel}
              ledger={ledger}
              onCamera={() => navigate('/staff/camera')}
            />
          )}

          {activeSection === 'attendance' && (
            <AttendanceSection
              monthLabel={monthLabel}
              selectedMonth={selectedMonth}
              maxMonth={currentMonth}
              maxDate={currentDate}
              onMonthChange={changeMonth}
              calendar={calendar}
              selectedCalendarDay={selectedCalendarDay}
              onSelectCalendarDate={selectCalendarDate}
              attendance={pagedAttendance}
              attendanceTotal={filteredAttendance.length}
              attendancePage={attendancePage}
              onAttendancePage={setAttendancePage}
              dateFilter={attendanceDateFilter}
              onDateFilter={setAttendanceDate}
              onToday={showToday}
              onAllDates={() => { setAttendanceDateFilter(''); setAttendancePage(1) }}
              search={attendanceSearch}
              onSearch={(value) => { setAttendanceSearch(value); setAttendancePage(1) }}
              status={attendanceStatus}
              onStatus={(value) => { setAttendanceStatus(value); setAttendancePage(1) }}
              amountMinimum={attendanceAmountMin}
              amountMaximum={attendanceAmountMax}
              onAmountMinimum={(value) => { setAttendanceAmountMin(value); setAttendancePage(1) }}
              onAmountMaximum={(value) => { setAttendanceAmountMax(value); setAttendancePage(1) }}
            />
          )}

          {activeSection === 'money' && (
            <MoneySection
              monthLabel={monthLabel}
              selectedMonth={selectedMonth}
              maxMonth={currentMonth}
              maxDate={currentDate}
              onMonthChange={changeMonth}
              ledger={ledger}
              advances={pagedAdvances}
              advanceTotal={filteredAdvances.length}
              advancePage={advancePage}
              onAdvancePage={setAdvancePage}
              payouts={pagedPayouts}
              payoutTotal={filteredPayouts.length}
              payoutPage={payoutPage}
              onPayoutPage={setPayoutPage}
              search={transactionSearch}
              onSearch={(value) => {
                setTransactionSearch(value)
                setAdvancePage(1)
                setPayoutPage(1)
              }}
              dateFilter={transactionDateFilter}
              onDateFilter={setTransactionDate}
              onToday={showToday}
              onAllDates={() => {
                setTransactionDateFilter('')
                setAdvancePage(1)
                setPayoutPage(1)
              }}
              amountMinimum={transactionAmountMin}
              amountMaximum={transactionAmountMax}
              onAmountMinimum={(value) => {
                setTransactionAmountMin(value)
                setAdvancePage(1)
                setPayoutPage(1)
              }}
              onAmountMaximum={(value) => {
                setTransactionAmountMax(value)
                setAdvancePage(1)
                setPayoutPage(1)
              }}
              slipBusy={slipBusy}
              onDownloadSlip={downloadSlip}
            />
          )}

          {activeSection === 'profile' && <ProfileSection worker={worker} shop={shop} />}
      </section>

      <nav className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur lg:hidden" aria-label="Worker dashboard">
        <span
          className="mobile-bottom-nav-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${activeSectionIndex * 100}%)` }}
        />
        {navigation.map((item) => (
          <NavButton key={item.id} item={item} active={activeSection === item.id} onClick={chooseSection} mobile />
        ))}
      </nav>
      <StatusModal open={Boolean(pageError)} type="error" title="Unable to load this update" message={pageError} onClose={() => setPageError('')} actionLabel="Try again" />
      <StatusModal open={Boolean(syncNotice)} type={pendingOfflineCount > 0 || !online ? 'warning' : 'success'} title={pendingOfflineCount > 0 || !online ? 'Offline update' : 'Update complete'} message={syncNotice} onClose={() => setSyncNotice('')} actionLabel="OK" />
    </main>
  )
}

function TodaySection({ worker, attendance, cameraRequired, holiday, todayMinutes, overtimeLabel, monthLabel, ledger, onCamera }) {
  return (
    <div className="grid gap-4">
      <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Today</p>
        <h2 className="mt-1 font-heading text-xl font-bold text-obsidian">Welcome, {worker.worker_name}</h2>
        <p className="mt-1 text-sm text-slate-600">{formatDate(getIndiaDate())} · {worker.shop_name}</p>

        <div className="mt-5 rounded-control border border-slate-200 bg-slate-50 p-4">
          {attendance ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-obsidian">
                    {attendance.check_out_time ? 'Shift complete' : 'You are clocked in'}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    In {formatTime(attendance.check_in_time)}
                    {attendance.check_out_time && ` · Out ${formatTime(attendance.check_out_time)}`}
                  </p>
                  {attendance.auto_clock_out && <AutoClockOutBadge />}
                </div>
                {!attendance.check_out_time && (
                  <button type="button" className="btn-primary min-h-10 px-4" onClick={onCamera}>
                    <span className="inline-flex items-center gap-2"><Icon name="camera" size={18} /> Clock Out with Photo</span>
                  </button>
                )}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Metric label="Worked duration" value={formatDuration(todayMinutes)} />
                <Metric
                  label="Today earned"
                  value={attendance.check_out_time || attendance.early_leave_minutes > 0
                    ? formatMoney(attendance.earned_amount)
                    : 'Calculated at clock-out'}
                />
                <Metric label="Overtime status" value={overtimeLabel} />
              </div>
              {attendance.auto_clock_out && (
                <p className="mt-3 text-xs leading-5 text-amber-900">
                  Your shift was closed automatically 3 hours after shift end because clock-out was missed. This entry has zero overtime.
                </p>
              )}
              {attendance.early_leave_minutes > 0 && (
                <p className="mt-3 text-xs leading-5 text-slate-600">
                  Early-leave pay is based on the actual worked minutes at the per-minute rate.
                </p>
              )}
            </>
          ) : cameraRequired ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-obsidian">Clock-in is required</p>
                <p className="mt-1 text-sm text-slate-600">Continue to the camera gate to take your selfie and record attendance.</p>
              </div>
              <button type="button" className="btn-primary min-h-10 px-4" onClick={onCamera}>
                <span className="inline-flex items-center gap-2"><Icon name="camera" size={18} /> Clock In</span>
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-700">
              {holiday?.is_paid_holiday ? `Today is a paid holiday: ${holiday.title}. No clock-in is required.` : 'No clock-in is required today.'}
            </p>
          )}
        </div>
      </section>

      <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
        <SectionHeading title={`${monthLabel} at a glance`} subtitle="Month-to-date totals from recorded attendance and payroll." />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <Metric label="Present days" value={ledger.presentDays} />
          <Metric label="Paid holidays" value={ledger.paidHolidays} />
          <Metric label="Worked duration" value={formatDuration(ledger.workedMinutes)} />
          <Metric label="Early-leave duration" value={formatDuration(ledger.earlyLeaveMinutes)} />
          <Metric label="Overtime" value={`${formatDuration(ledger.overtimeMinutes)} · ${formatMoney(ledger.overtimeAmount)}`} />
          <Metric label="Earned this month" value={formatMoney(ledger.grossEarnings)} />
          <Metric label="Advances this month" value={formatMoney(ledger.advances)} />
          <Metric label="Pending through month" value={formatMoney(ledger.currentBalance)} />
        </div>
      </section>
    </div>
  )
}

function AttendanceSection({
  monthLabel,
  selectedMonth,
  maxMonth,
  maxDate,
  onMonthChange,
  calendar,
  selectedCalendarDay,
  onSelectCalendarDate,
  attendance,
  attendanceTotal,
  attendancePage,
  onAttendancePage,
  dateFilter,
  onDateFilter,
  onToday,
  onAllDates,
  search,
  onSearch,
  status,
  onStatus,
  amountMinimum,
  amountMaximum,
  onAmountMinimum,
  onAmountMaximum,
}) {
  return (
    <div className="grid gap-4">
      <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
        <SectionHeading title="Calendar & attendance" subtitle="Choose a month to review your complete recorded attendance history." />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <MonthPicker value={selectedMonth} max={maxMonth} onChange={onMonthChange} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={onToday}>Today</button>
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={onAllDates}>All dates</button>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-7 gap-1.5 max-[280px]:gap-1 sm:gap-2" role="grid" aria-label={`${monthLabel} attendance calendar`}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <div className="py-1 text-center text-[10px] font-bold uppercase text-slate-500 sm:text-xs" role="columnheader" key={day}>{day}</div>
          ))}
          {calendar.map((day, index) => day ? (
            <button
              type="button"
              key={day.date}
              role="gridcell"
              aria-label={`${formatDate(day.date)}: ${day.label}`}
              aria-pressed={selectedCalendarDay?.date === day.date}
              disabled={day.date > maxDate}
              onClick={() => onSelectCalendarDate(day.date)}
              className={`min-h-[58px] rounded-control border p-1 text-left transition disabled:cursor-not-allowed disabled:opacity-50 max-[280px]:min-h-11 max-[280px]:p-0.5 max-[280px]:text-center sm:min-h-[72px] sm:p-2 ${
                selectedCalendarDay?.date === day.date
                  ? 'border-cobalt bg-blue-50 ring-1 ring-cobalt'
                  : day.kind === 'present'
                    ? 'border-emerald-200 bg-emerald-50'
                    : day.kind === 'holiday'
                      ? 'border-violet-200 bg-violet-50'
                      : day.kind === 'missed'
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-slate-100 bg-slate-50'
              }`}
            >
              <span className="text-xs font-bold text-obsidian sm:text-sm">{day.date.slice(-2).replace(/^0/, '')}</span>
              <span className="mt-1 block truncate text-[9px] leading-3 text-slate-600 max-[280px]:hidden sm:text-[11px] sm:leading-4">{day.shortLabel}</span>
              <span
                aria-hidden="true"
                className={`mx-auto mt-1 hidden h-1.5 w-1.5 rounded-full max-[280px]:block ${
                  day.kind === 'present' ? 'bg-emerald-600' : day.kind === 'holiday' ? 'bg-violet-600' : day.kind === 'missed' ? 'bg-amber-600' : 'bg-slate-400'
                }`}
              />
            </button>
          ) : (
            <div key={`empty-${index}`} aria-hidden="true" />
          ))}
        </div>
        {selectedCalendarDay && (
          <div className="mt-4 rounded-control border border-slate-200 p-4">
            <p className="text-sm font-bold text-obsidian">{formatDate(selectedCalendarDay.date)} · {selectedCalendarDay.label}</p>
            {selectedCalendarDay.attendance ? (
              <div className="mt-2 grid gap-1 text-sm text-slate-600 sm:grid-cols-2">
                <p>In: {formatTime(selectedCalendarDay.attendance.check_in_time)} · Out: {formatTime(selectedCalendarDay.attendance.check_out_time)}</p>
                <p>Worked: {formatWorked(selectedCalendarDay.attendance)} · Earned: {formatMoney(selectedCalendarDay.attendance.earned_amount)}</p>
                {selectedCalendarDay.attendance.auto_clock_out && <AutoClockOutBadge />}
                {selectedCalendarDay.attendance.auto_clock_out && (
                  <p className="mt-2 text-xs text-amber-900">Clock-out was missed; the system closed the shift 3 hours after shift end and recorded zero overtime.</p>
                )}
              </div>
            ) : (
              <p className="mt-1 text-sm text-slate-600">{selectedCalendarDay.detail}</p>
            )}
          </div>
        )}
      </section>

      <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="font-heading text-lg font-bold text-obsidian">Attendance history</h3>
            <p className="mt-1 text-xs text-slate-500">Read-only records for {monthLabel}; contact your owner/manager if something needs correction.</p>
          </div>
          <p className="text-sm font-semibold text-slate-600">{attendanceTotal} record{attendanceTotal === 1 ? '' : 's'}</p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="field-label">Search
            <input className="field-input" type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Status, date, time or amount" aria-label="Search attendance history" />
          </label>
          <label className="field-label">Date
            <ProfessionalDatePicker label="" value={dateFilter} max={maxDate} onChange={onDateFilter} />
          </label>
          <label className="field-label">Status
            <SelectField className="field-input" value={status} onChange={(event) => onStatus(event.target.value)} aria-label="Filter attendance status">
            <option value="all">All records</option>
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="holiday">Holiday</option>
            <option value="missed">Missed clock-out</option>
            </SelectField>
          </label>
          <AmountRangeFilter
            minimum={amountMinimum}
            maximum={amountMaximum}
            onMinimumChange={onAmountMinimum}
            onMaximumChange={onAmountMaximum}
            className="sm:col-span-2 xl:col-span-1"
          />
        </div>
        <div className="mt-4 grid gap-3">
          {attendanceTotal === 0 ? (
            <EmptyState>No attendance records match this month and filter.</EmptyState>
          ) : attendance.map((record) => (
            <article key={record.id} className="rounded-control border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-obsidian">{formatDate(record.att_date)}</p>
                  <p className="mt-1 text-xs capitalize text-slate-500">{record.status}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-obsidian">{formatWorked(record)}</p>
                  <p className="mt-1 text-xs text-slate-500">Earned {formatMoney(record.earned_amount ?? 0)}</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600 sm:grid-cols-4">
                <p>In {formatTime(record.check_in_time)}</p>
                <p>Out {formatTime(record.check_out_time)}</p>
                <p>Early leave {formatDuration(record.early_leave_minutes || 0)}</p>
                <p>OT {record.auto_clock_out ? '0h 0m' : `${formatDuration(record.overtime_minutes || 0)} · ${formatMoney(record.overtime_amt || 0)}`}</p>
              </div>
              {record.auto_clock_out && (
                <div className="mt-3 rounded-control bg-amber-50 p-3">
                  <AutoClockOutBadge />
                  <p className="mt-1 text-xs leading-5 text-amber-900">Clock-out was missed. The system closed this shift at shift end + 3 hours; overtime is zero.</p>
                </div>
              )}
            </article>
          ))}
        </div>
        <ListPagination page={attendancePage} pageSize={8} total={attendanceTotal} onPageChange={onAttendancePage} label="attendance records" />
      </section>
    </div>
  )
}

function MoneySection({
  monthLabel,
  selectedMonth,
  maxMonth,
  maxDate,
  onMonthChange,
  ledger,
  advances,
  advanceTotal,
  advancePage,
  onAdvancePage,
  payouts,
  payoutTotal,
  payoutPage,
  onPayoutPage,
  search,
  onSearch,
  dateFilter,
  onDateFilter,
  onToday,
  onAllDates,
  amountMinimum,
  amountMaximum,
  onAmountMinimum,
  onAmountMaximum,
  slipBusy,
  onDownloadSlip,
}) {
  return (
    <div className="grid gap-4">
      <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <SectionHeading title="Money, advances & payouts" subtitle="Your read-only salary ledger, calculated using recorded earnings and payments." />
          <button type="button" className="btn-primary min-h-10 shrink-0 px-4" onClick={onDownloadSlip} disabled={slipBusy}>
            <span className="inline-flex items-center gap-2"><Icon name="download" size={18} /> {slipBusy ? 'Preparing PDF...' : 'Download PDF slip'}</span>
          </button>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <MonthPicker value={selectedMonth} max={maxMonth} onChange={onMonthChange} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={onToday}>Today</button>
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={onAllDates}>All dates</button>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="field-label sm:col-span-2 xl:col-span-1">Search
            <input className="field-input" type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Date, note, amount or mode" />
          </label>
          <label className="field-label">Date
            <ProfessionalDatePicker label="" value={dateFilter} max={maxDate} onChange={onDateFilter} />
          </label>
          <AmountRangeFilter
            minimum={amountMinimum}
            maximum={amountMaximum}
            onMinimumChange={onAmountMinimum}
            onMaximumChange={onAmountMaximum}
            className="sm:col-span-2 xl:col-span-2"
          />
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-500">
          The balance is calculated through {monthLabel}: prior carry-forward + earnings (including server-recorded overtime) − advances − salary payouts. Payout covered months are descriptive; each payout reduces the ledger on its payout date.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <Metric label="Present earnings" value={formatMoney(ledger.presentEarnings)} />
          <Metric label="Paid holiday earnings" value={formatMoney(ledger.paidHolidayEarnings)} />
          <Metric label="Piece earnings" value={formatMoney(ledger.pieceEarnings)} />
          <Metric label="Overtime earnings" value={`${formatDuration(ledger.overtimeMinutes)} · ${formatMoney(ledger.overtimeAmount)}`} />
          <Metric label="Gross earnings" value={formatMoney(ledger.grossEarnings)} />
          <Metric label="Carry-forward" value={formatMoney(ledger.carryForward)} />
          <Metric label="Advances this month" value={formatMoney(ledger.advances)} />
          <Metric label="Salary paid this month" value={formatMoney(ledger.salaryPaid)} />
          <Metric label="Cumulative salary paid" value={formatMoney(ledger.totalSalaryPaid)} />
          <Metric label={ledger.currentBalance < 0 ? 'Credit balance' : 'Net pending'} value={formatMoney(Math.abs(ledger.currentBalance))} />
        </div>
        {ledger.lastPayout && (
          <div className="mt-4 rounded-control border border-slate-200 bg-slate-50 p-3 text-sm">
            <span className="font-semibold text-obsidian">Last salary payout:</span>{' '}
            {formatDate(ledger.lastPayout.payout_date)} · {formatMoney(ledger.lastPayout.amount)} · {periodLabel(ledger.lastPayout)}
          </div>
        )}
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <TransactionList
          title="Advance history"
          monthLabel={monthLabel}
          search={search}
          total={advanceTotal}
          page={advancePage}
          onPageChange={onAdvancePage}
          empty="No advances recorded for this month."
          items={advances.map((item) => ({
            id: item.id,
            date: item.adv_date,
            amount: item.amount,
            detail: item.note || 'Advance',
          }))}
        />
        <TransactionList
          title="Salary payout history"
          monthLabel={monthLabel}
          search={search}
          total={payoutTotal}
          page={payoutPage}
          onPageChange={onPayoutPage}
          empty="No salary payouts recorded for this month."
          items={payouts.map((item) => ({
            id: item.id,
            date: item.payout_date,
            amount: item.amount,
            detail: `${String(item.payment_mode || 'other').toUpperCase()} · ${periodLabel(item)}${item.note ? ` · ${item.note}` : ''}`,
          }))}
        />
      </section>
    </div>
  )
}

function ProfileSection({ worker, shop }) {
  return (
    <section className="rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
      <SectionHeading title="Profile & shift rules" subtitle="Your details and the attendance/payroll rules configured for this workplace. These settings are read-only here." />
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <InfoCard title="Worker profile">
          <InfoRow label="Name" value={worker.worker_name} />
          <InfoRow label="Mobile" value={worker.mobile || 'Not provided'} />
          <InfoRow label="Workplace" value={worker.shop_name} />
          <InfoRow label="Monthly salary" value={formatMoney(worker.monthly_salary)} />
          <InfoRow label="Per-day rate" value={formatMoney(worker.per_day_rate)} />
          <InfoRow label="Per-minute rate" value={formatMoney(worker.per_minute_rate)} />
          <InfoRow label="Piece rate" value={formatMoney(worker.piece_rate)} />
        </InfoCard>
        <InfoCard title="Shift & attendance rules">
          <InfoRow label="Shift time" value={shop.shift_start && shop.shift_end ? `${formatClock(shop.shift_start)} – ${formatClock(shop.shift_end)}` : 'Not set by owner'} />
          <InfoRow label="Shift duration" value={`${Number(shop.shift_hours || 8)} hours`} />
          <InfoRow label="Late allowance" value={`${Number(shop.late_allowance_minutes ?? 30)} minutes`} />
          <InfoRow label="Overtime grace" value={`${Number(shop.overtime_grace_minutes ?? 30)} minutes`} />
          <InfoRow label="Salary basis" value={shop.salary_basis === 'actual' ? 'Actual days in month' : 'Fixed 30 days'} />
          <InfoRow label="Automatic clock-out" value="3 hours after scheduled shift end" />
        </InfoCard>
      </div>
      <div className="mt-4 rounded-control border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-900">
        <p><strong>Late:</strong> lateness is counted only after the configured allowance; ask the owner/manager how it affects your pay.</p>
        <p className="mt-1"><strong>Overtime:</strong> if time after shift end exceeds the grace period, all extra minutes from shift end—including the grace minutes—are counted.</p>
        <p className="mt-1"><strong>Missed clock-out:</strong> automatic closure is at shift end + 180 minutes and records zero overtime.</p>
        <p className="mt-1">Worker access is read-only. Attendance corrections and pay/rate changes must be handled by the owner/manager.</p>
      </div>
    </section>
  )
}

function MonthPicker({ value, max, onChange }) {
  return (
    <ProfessionalMonthPicker className="mt-4 max-w-xs" label="Month" value={value} max={max} onChange={(nextValue) => {
      if (nextValue && nextValue <= max) onChange(nextValue)
    }} />
  )
}

function TransactionList({ title, monthLabel, total, page, onPageChange, empty, items }) {
  return (
    <section className="min-w-0 rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-heading text-lg font-bold text-obsidian">{title}</h3>
          <p className="mt-1 text-xs text-slate-500">{monthLabel} · {total} record{total === 1 ? '' : 's'}</p>
        </div>
      </div>
      <div className="mt-3 divide-y divide-slate-100 rounded-control border border-slate-200">
        {total === 0 ? (
          <p className="p-3 text-sm text-slate-500">{empty}</p>
        ) : items.map((item) => (
          <div className="flex min-w-0 items-start justify-between gap-3 p-3" key={item.id}>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-obsidian">{formatDate(item.date)}</p>
              <p className="mt-1 break-words text-xs leading-5 text-slate-500">{item.detail}</p>
            </div>
            <p className="shrink-0 text-sm font-bold text-obsidian">{formatMoney(item.amount)}</p>
          </div>
        ))}
      </div>
      <ListPagination page={page} pageSize={8} total={total} onPageChange={onPageChange} label={title.toLowerCase()} />
    </section>
  )
}

function NavButton({ item, active, onClick, mobile = false, collapsed = false, index = 0 }) {
  return (
    <button
      type="button"
      onClick={() => onClick(item.id)}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed && !mobile ? item.label : undefined}
      title={collapsed && !mobile ? item.label : undefined}
      style={!mobile ? { '--item-index': index } : undefined}
      className={mobile
        ? `mobile-bottom-nav-item relative z-[1] flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold leading-3 ${active ? 'mobile-bottom-nav-active text-cobalt' : 'text-slate-500'}`
        : `dashboard-sidebar-nav-item owner-sidebar-nav-button relative z-[1] flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold transition-colors ${collapsed ? 'lg:justify-center lg:px-0' : ''} ${active ? 'bg-transparent text-cobalt' : 'bg-transparent text-slate-600 hover:bg-slate-50 hover:text-obsidian'}`}
    >
      <span className={mobile
        ? 'mobile-bottom-nav-icon grid h-8 w-8 place-items-center rounded-full'
        : `grid h-9 w-9 shrink-0 place-items-center rounded-full text-current transition-all duration-300 ${active ? 'owner-sidebar-icon-active bg-cobalt text-white' : ''}`}
      >
        <Icon name={item.icon} size={18} />
      </span>
      <span className={mobile ? 'mobile-bottom-nav-label max-w-full text-center' : collapsed ? 'lg:hidden' : ''}>
        {mobile ? item.shortLabel || item.label : item.label}
      </span>
    </button>
  )
}

function SectionHeading({ title, subtitle }) {
  return (
    <div>
      <h2 className="font-heading text-lg font-bold text-obsidian sm:text-xl">{title}</h2>
      <p className="mt-1 text-sm leading-5 text-slate-600">{subtitle}</p>
    </div>
  )
}

function Metric({ label, value }) {
  return (
    <div className="min-w-0 rounded-control border border-slate-200 p-3">
      <p className="text-xs leading-4 text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-bold text-obsidian sm:text-base">{value}</p>
    </div>
  )
}

function InfoCard({ title, children }) {
  return (
    <div className="rounded-control border border-slate-200 p-4">
      <h3 className="mb-3 text-sm font-bold text-obsidian">{title}</h3>
      <div className="divide-y divide-slate-100">{children}</div>
    </div>
  )
}

function InfoRow({ label, value }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="break-words text-right font-semibold text-obsidian">{value}</span>
    </div>
  )
}

function EmptyState({ children }) {
  return <p className="rounded-control border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">{children}</p>
}

function AutoClockOutBadge() {
  return <span className="mt-2 inline-flex max-w-full rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold leading-4 text-amber-900">Auto Clock-Out • Missed</span>
}

function makeCalendar(year, month, attendanceRecords, holidayRecords, today) {
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const daysInMonth = new Date(year, month, 0).getDate()
  const firstWeekday = new Date(year, month - 1, 1).getDay()
  const attendanceByDate = new Map(attendanceRecords.map((record) => [record.att_date, record]))
  const holidayByDate = new Map(holidayRecords.map((holiday) => [holiday.holiday_date, holiday]))
  const days = Array(firstWeekday).fill(null)
  for (let number = 1; number <= daysInMonth; number += 1) {
    const date = `${monthKey}-${String(number).padStart(2, '0')}`
    const attendance = attendanceByDate.get(date)
    const holiday = holidayByDate.get(date)
    let kind = 'none'
    let label = 'No attendance record'
    let shortLabel = '—'
    let detail = 'No attendance or holiday record is available for this date.'
    if (attendance?.auto_clock_out) {
      kind = 'missed'
      label = 'Auto Clock-Out · Missed'
      shortLabel = 'Missed'
      detail = 'Clock-out was missed; the automatic entry has zero overtime.'
    } else if (attendance?.status === 'present') {
      kind = 'present'
      label = 'Present'
      shortLabel = 'Present'
    } else if (attendance) {
      kind = attendance.status === 'holiday' ? 'holiday' : 'none'
      label = capitalize(attendance.status)
      shortLabel = label
    } else if (holiday) {
      kind = 'holiday'
      label = holiday.is_paid_holiday ? 'Paid holiday' : 'Holiday'
      shortLabel = holiday.is_paid_holiday ? 'Paid hol.' : 'Holiday'
      detail = holiday.title
    } else if (date > today) {
      label = 'Upcoming'
      shortLabel = 'Upcoming'
      detail = 'This date has not happened yet.'
    }
    days.push({ date, attendance, holiday, kind, label, shortLabel, detail })
  }
  return days
}

function filterTransactions(items, query, dateFilter, amountMinimum, amountMaximum, getSearchText) {
  const normalized = query.trim().toLowerCase()
  return items.filter((item) => (
    (!dateFilter || getSearchText(item).startsWith(dateFilter)) &&
    matchesAmountRange(item.amount, amountMinimum, amountMaximum) &&
    (!normalized || getSearchText(item).toLowerCase().includes(normalized))
  ))
}

function formatWorked(record) {
  if (record.worked_minutes != null) return formatDuration(record.worked_minutes)
  if (record.check_out_time) return formatDuration(calculateWorkedMinutes(record.check_in_time, record.check_out_time))
  return 'In progress'
}

function formatMoney(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

function formatTime(value) {
  return value
    ? new Date(value).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
    : '—'
}

function formatClock(value) {
  return value ? new Date(`1970-01-01T${String(value).slice(0, 5)}:00+05:30`).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  }) : '—'
}

function formatDate(value) {
  if (!value) return '—'
  return new Date(`${value.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function periodLabel(payout) {
  const start = payout.period_start?.slice(0, 7)
  const end = payout.period_end?.slice(0, 7)
  return start && end && start !== end ? `${start} – ${end}` : start || 'Period not specified'
}

function capitalize(value) {
  return String(value || '').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

async function createWorkerSalarySlip({
  worker,
  shop,
  monthLabel,
  selectedMonth,
  cutoffDate,
  ledger,
  attendanceRecords,
  advanceRecords,
  payoutRecords,
}) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const margin = 16
  const contentWidth = pageWidth - margin * 2
  const navy = [22, 38, 67]
  let y = 18

  pdf.setFillColor(...navy)
  pdf.rect(0, 0, pageWidth, 38, 'F')
  pdf.setTextColor(255, 255, 255)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(15)
  pdf.text(String(worker.shop_name || 'TallyGo Workspace').slice(0, 50), margin, 15)
  pdf.setFontSize(10)
  pdf.setFont('helvetica', 'normal')
  pdf.text('WORKER SALARY & LEDGER STATEMENT', margin, 24)
  pdf.text(`${monthLabel} · Statement date ${getIndiaDate()}`, margin, 31)
  y = 48

  const ensureSpace = (height) => {
    if (y + height > 280) {
      pdf.addPage()
      y = 20
    }
  }
  const section = (title) => {
    ensureSpace(14)
    pdf.setTextColor(...navy)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(11)
    pdf.text(title, margin, y)
    y += 6
    pdf.setDrawColor(220, 226, 234)
    pdf.line(margin, y, pageWidth - margin, y)
    y += 6
  }
  const line = (label, value, x = margin, atY = y, width = contentWidth) => {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(100, 116, 139)
    pdf.text(String(label), x, atY)
    pdf.setFont('helvetica', 'bold')
    pdf.setTextColor(30, 41, 59)
    pdf.text(String(value), x + width, atY, { align: 'right' })
  }
  const money = (value) => `INR ${Number(value || 0).toFixed(2)}`
  const advancesToDate = advanceRecords
    .filter((item) => item.worker_id === worker.worker_id && item.adv_date <= cutoffDate)
    .sort((left, right) => left.adv_date.localeCompare(right.adv_date))
  const payoutsToDate = payoutRecords
    .filter((item) => item.worker_id === worker.worker_id && item.payout_date <= cutoffDate)
    .sort((left, right) => left.payout_date.localeCompare(right.payout_date))
  const monthAttendance = attendanceRecords.filter((item) => item.att_date.slice(0, 7) === selectedMonth && item.att_date <= cutoffDate)
  const missedCount = monthAttendance.filter((item) => item.auto_clock_out).length

  pdf.setTextColor(30, 41, 59)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(13)
  pdf.text(String(worker.worker_name).slice(0, 60), margin, y)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.setTextColor(100, 116, 139)
  pdf.text(`Mobile: ${worker.mobile || 'Not provided'}`, margin, y + 6)
  pdf.text(`Salary basis: ${shop.salary_basis === 'actual' ? 'Actual month days' : 'Fixed 30 days'}`, pageWidth - margin, y + 6, { align: 'right' })
  y += 17

  section('LEDGER SUMMARY')
  const summary = [
    ['Current-period earnings', money(ledger.grossEarnings)],
    ['Carry-forward balance', money(ledger.carryForward)],
    ['Advances this month', money(ledger.advances)],
    ['Cumulative advances', money(ledger.cumulativeAdvances)],
    ['Salary paid this month', money(ledger.salaryPaid)],
    ['Cumulative salary paid', money(ledger.totalSalaryPaid)],
    ['Net pending through period', money(ledger.currentBalance)],
  ]
  for (let index = 0; index < summary.length; index += 2) {
    ensureSpace(9)
    line(summary[index][0], summary[index][1], margin, y, contentWidth / 2 - 4)
    if (summary[index + 1]) line(summary[index + 1][0], summary[index + 1][1], pageWidth / 2 + 2, y, contentWidth / 2 - 4)
    y += 7
  }
  y += 3

  section('ATTENDANCE & EARNINGS')
  const attendanceSummary = [
    ['Present days', ledger.presentDays],
    ['Paid holidays', ledger.paidHolidays],
    ['Half-days', ledger.halfDays],
    ['Worked duration', formatDuration(ledger.workedMinutes)],
    ['Early going', `${ledger.earlyGoingCount} times · ${formatDuration(ledger.earlyLeaveMinutes)}`],
    ['Early-going impact', money(ledger.earlyGoingImpact)],
    ['Overtime', `${formatDuration(ledger.overtimeMinutes)} · ${money(ledger.overtimeAmount)}`],
    ['Piece earnings', money(ledger.pieceEarnings)],
    ['Auto clock-outs missed', `${missedCount} · 0 overtime`],
  ]
  for (let index = 0; index < attendanceSummary.length; index += 2) {
    ensureSpace(9)
    line(attendanceSummary[index][0], attendanceSummary[index][1], margin, y, contentWidth / 2 - 4)
    if (attendanceSummary[index + 1]) line(attendanceSummary[index + 1][0], attendanceSummary[index + 1][1], pageWidth / 2 + 2, y, contentWidth / 2 - 4)
    y += 7
  }

  section('LAST SALARY PAYOUT')
  if (ledger.lastPayout) {
    line('Date / period', `${ledger.lastPayout.payout_date} · ${periodLabel(ledger.lastPayout)}`)
    y += 7
    line('Amount / mode', `${money(ledger.lastPayout.amount)} · ${String(ledger.lastPayout.payment_mode).toUpperCase()}`)
    y += 8
  } else {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(100, 116, 139)
    pdf.text('No salary payout recorded through this statement period.', margin, y)
    y += 8
  }

  const drawTransactions = (title, items, dateKey, amountLabel) => {
    section(title)
    if (!items.length) {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(9)
      pdf.setTextColor(100, 116, 139)
      pdf.text(`No ${title.toLowerCase()} recorded through this statement period.`, margin, y)
      y += 8
      return
    }
    items.forEach((item) => {
      const period = item.period_start ? ` · ${periodLabel(item)}` : ''
      const note = String(item.payment_mode
        ? `${item.payment_mode.toUpperCase()}${period}${item.note ? ` · ${item.note}` : ''}`
        : item.note || '—')
      const wrapped = pdf.splitTextToSize(note, contentWidth - 64)
      const rowHeight = Math.max(7, wrapped.length * 4)
      ensureSpace(rowHeight + 2)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(8)
      pdf.setTextColor(71, 85, 105)
      pdf.text(item[dateKey], margin, y)
      pdf.text(wrapped, margin + 32, y)
      pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(30, 41, 59)
      pdf.text(`${amountLabel} ${Number(item.amount).toFixed(2)}`, pageWidth - margin, y, { align: 'right' })
      y += rowHeight + 2
    })
    y += 3
  }
  drawTransactions('ITEMIZED ADVANCES', advancesToDate, 'adv_date', 'INR')
  drawTransactions('SALARY PAYOUT HISTORY', payoutsToDate, 'payout_date', 'INR')

  ensureSpace(8)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8)
  pdf.setTextColor(148, 163, 184)
  pdf.text('Generated by TallyGo · Read-only statement based on recorded shop data.', margin, y)
  return pdf
}
