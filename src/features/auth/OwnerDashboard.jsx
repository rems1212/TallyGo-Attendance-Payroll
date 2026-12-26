import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/ui/Icon'
import DashboardSidebarBrand from '../../components/brand/DashboardSidebarBrand'
import LoadingScreen from '../../components/ui/LoadingScreen'
import AmountRangeFilter from '../../components/ui/AmountRangeFilter'
import ListPagination from '../../components/ui/ListPagination'
import SelectField from '../../components/ui/SelectField'
import StatusModal from '../../components/ui/StatusModal'
import ErrorSupportCard from '../../components/support/ErrorSupportCard'
import SupportHub from '../../components/support/SupportHub'
import SupportHubTrigger from '../../components/support/SupportHubTrigger'
import RecoveryFactorSettings from './RecoveryFactorSettings'
import ConfirmModal from '../../components/ui/ConfirmModal'
import OwnerBilling from './OwnerBilling'
import OwnerBillingEntryModal from './OwnerBillingEntryModal'
import { DatePicker, DateTimePicker, MonthPicker, TimePicker } from '../../components/ui/ProfessionalCalendar'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import {
  calculateLateMinutes,
  calculateAttendanceEarnings,
  calculateWorkedMinutes,
  calculateOvertimeMinutes,
  calculatePerDayRate,
  calculatePerMinuteRate,
  calculateWorkerSalaryLedger,
  formatDuration,
  getShiftDurationHours,
  hasShiftHoursMismatch,
} from '../../utils/payroll'
import { formatAttendanceTime, getIndiaDate } from '../../utils/date'
import { matchesAmountRange, paginateItems } from '../../utils/listFilters'
import {
  getExpiryReminderDismissalKey,
  getTrialWarningDismissalKey,
  getOwnerEntryPopup,
  resolveOwnerEntryPopup,
} from '../../utils/ownerEntryPopups'

const workerColumns = 'id,shop_id,name,mobile,monthly_salary,per_day_rate,piece_rate,is_active,created_at,updated_at'
const listPageSize = 8
const tabs = [
  ['dashboard', 'Dashboard', 'dashboard'],
  ['attendance', 'Attendance', 'camera'],
  ['workers', 'Workers', 'users'],
  ['qr', 'QR Codes', 'qr'],
  ['shop', 'Shop settings', 'store'],
  ['advances', 'Advances', 'wallet'],
  ['payouts', 'Salary payouts', 'wallet'],
  ['holidays', 'Holidays', 'calendar'],
  ['payroll', 'Payroll', 'download'],
  ['profile', 'Owner profile', 'profile'],
  ['support', 'Support', 'help'],
  ['subscription', 'Subscription', 'wallet'],
]

async function fetchAllRows(queryFactory) {
  const pageSize = 1000
  const rows = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error: queryError } = await queryFactory().range(offset, offset + pageSize - 1)
    if (queryError) throw queryError
    const page = data || []
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

function formatMoney(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

function toLocalDateTimeValue(value) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).map(({ type, value: partValue }) => [type, partValue]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

function indiaDateTimeToIso(value) {
  const date = new Date(`${value}:00+05:30`)
  if (!Number.isFinite(date.getTime())) throw new Error('Enter a valid attendance time.')
  return date.toISOString()
}

function isMobileDevice() {
  if (navigator.userAgentData?.mobile) return true
  if (/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)) return true
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

function MetricCard({ label, value, icon, onClick }) {
  const Component = onClick ? 'button' : 'div'
  return (
    <Component
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`min-w-0 rounded-card border border-slate-200 bg-white p-4 text-left shadow-card ${onClick ? 'group transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus-visible:outline-none focus-visible:ring-0' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={`break-words text-xs font-medium text-slate-500 ${onClick ? 'group-hover:text-cobalt group-focus-visible:text-cobalt group-active:text-cobalt' : ''}`}>{label}</p>
        {icon && <span className="text-cobalt"><Icon name={icon} size={17} /></span>}
      </div>
      <p className={`mt-2 break-words text-lg font-bold text-obsidian [overflow-wrap:anywhere] ${onClick ? 'group-hover:text-cobalt group-focus-visible:text-cobalt group-active:text-cobalt' : ''}`}>{value}</p>
    </Component>
  )
}

function AutoClockOutBadge() {
  return <span className="mt-1 inline-flex max-w-full rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold leading-4 text-amber-900">Auto Clock-Out • Missed</span>
}

export default function OwnerDashboard() {
  const { ownerShop, logoutOwner, refreshAccount, session } = useAuth()
  const navigate = useNavigate()
  const tabStorageKey = session?.user?.id ? `tallygo_owner_last_tab_${session.user.id}` : ''
  const today = getIndiaDate()
  const currentMonth = today.slice(0, 7)
  const [tab, setTab] = useState(() => {
    const savedTab = tabStorageKey ? localStorage.getItem(tabStorageKey) : ''
    return tabs.some(([id]) => id === savedTab) ? savedTab : 'dashboard'
  })
  const [shop, setShop] = useState(ownerShop || {})
  const [billingState, setBillingState] = useState(null)
  const [billingLoading, setBillingLoading] = useState(true)
  const [billingError, setBillingError] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(currentMonth)
  const [attendanceDateFilter, setAttendanceDateFilter] = useState(today)
  const [attendanceTypeFilter, setAttendanceTypeFilter] = useState('all')
  const [year, month] = selectedMonth.split('-').map(Number)
  const periodDate = new Date(year, month - 1, 1)
  const monthLabel = periodDate.toLocaleString('en-IN', { month: 'long', year: 'numeric' })
  const [moreOpen, setMoreOpen] = useState(false)
  const [moreMounted, setMoreMounted] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [supportOpen, setSupportOpen] = useState(false)
  const sidebarNavRef = useRef(null)
  const [sidebarIndicatorTop, setSidebarIndicatorTop] = useState(0)
  const [sidebarIndicatorHeight, setSidebarIndicatorHeight] = useState(0)
  useEffect(() => {
    if (!moreMounted || moreOpen) return undefined

    const closeDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 560
    const timeout = window.setTimeout(() => setMoreMounted(false), closeDuration)
    return () => window.clearTimeout(timeout)
  }, [moreMounted, moreOpen])

  function openMoreMenu() {
    setMoreMounted(true)
    setMoreOpen(true)
  }

  const [workers, setWorkers] = useState([])
  const [attendance, setAttendance] = useState([])
  const [todayAttendanceData, setTodayAttendanceData] = useState([])
  const [advances, setAdvances] = useState([])
  const [salaryPayouts, setSalaryPayouts] = useState([])
  const [holidays, setHolidays] = useState([])
  const [qrCodes, setQrCodes] = useState([])
  const [selfieUrls, setSelfieUrls] = useState({})
  const [workerSearch, setWorkerSearch] = useState('')
  const [workerAmountMin, setWorkerAmountMin] = useState('')
  const [workerAmountMax, setWorkerAmountMax] = useState('')
  const [workerPage, setWorkerPage] = useState(1)
  const [attendanceSearch, setAttendanceSearch] = useState('')
  const [attendanceAmountMin, setAttendanceAmountMin] = useState('')
  const [attendanceAmountMax, setAttendanceAmountMax] = useState('')
  const [attendancePage, setAttendancePage] = useState(1)
  const [advanceSearch, setAdvanceSearch] = useState('')
  const [advanceDateFilter, setAdvanceDateFilter] = useState(today)
  const [advanceAmountMin, setAdvanceAmountMin] = useState('')
  const [advanceAmountMax, setAdvanceAmountMax] = useState('')
  const [advancePage, setAdvancePage] = useState(1)
  const [holidaySearch, setHolidaySearch] = useState('')
  const [holidayDateFilter, setHolidayDateFilter] = useState(today)
  const [holidayPage, setHolidayPage] = useState(1)
  const [qrSearch, setQrSearch] = useState('')
  const [qrPage, setQrPage] = useState(1)
  const [payrollSearch, setPayrollSearch] = useState('')
  const [payrollAmountMin, setPayrollAmountMin] = useState('')
  const [payrollAmountMax, setPayrollAmountMax] = useState('')
  const [payrollPage, setPayrollPage] = useState(1)
  const [dashboardPopup, setDashboardPopup] = useState(null)
  const [dashboardPopupPage, setDashboardPopupPage] = useState(1)
  const [openPaymentFormRequest, setOpenPaymentFormRequest] = useState(0)
  const [dismissedExpiredPopupKey, setDismissedExpiredPopupKey] = useState(null)
  const [dismissedTrialWarningKey, setDismissedTrialWarningKey] = useState('')
  const [dismissedExpiryReminderKey, setDismissedExpiryReminderKey] = useState('')
  const [confirmRequest, setConfirmRequest] = useState(null)
  const [dashboardRecentPage, setDashboardRecentPage] = useState(1)
  const [selectedWorker, setSelectedWorker] = useState(null)
  const [selectedQr, setSelectedQr] = useState(null)
  const [qrImageState, setQrImageState] = useState({ id: null, url: '' })
  const qrImage = qrImageState.id === selectedQr?.id && qrImageState.content === selectedQr?.content
    ? qrImageState.url
    : ''
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const openSupportHub = useCallback(() => {
    setSupportOpen(true)
    setMoreOpen(false)
  }, [])
  const openSupportPage = useCallback(() => {
    setSupportOpen(false)
    setTab('support')
    setMoreOpen(false)
  }, [])
  const closeSupportHub = useCallback(() => setSupportOpen(false), [])
  useLayoutEffect(() => {
    const nav = sidebarNavRef.current
    if (!nav) return undefined

    const updateIndicator = () => {
      const activeItem = nav.querySelector('[aria-current="page"]')
      if (activeItem) {
        setSidebarIndicatorTop(activeItem.offsetTop)
        setSidebarIndicatorHeight(activeItem.offsetHeight)
      }
    }

    updateIndicator()
    window.addEventListener('resize', updateIndicator)
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateIndicator)
    resizeObserver?.observe(nav)
    return () => {
      window.removeEventListener('resize', updateIndicator)
      resizeObserver?.disconnect()
    }
  }, [tab, supportOpen, sidebarCollapsed, loading, billingLoading])
  const [profileForm, setProfileForm] = useState({
    name: session?.user?.user_metadata?.full_name || '',
    email: session?.user?.email || '',
  })

  const refreshBilling = useCallback(async (showLoading = false) => {
    if (!ownerShop?.id) return null
    if (showLoading) setBillingLoading(true)
    try {
      const { data, error: billingLoadError } = await supabase.rpc('get_shop_billing_state', {
        p_shop_id: ownerShop.id,
      })
      if (billingLoadError) throw billingLoadError
      if (!data || typeof data !== 'object') throw new Error('Billing status returned an unexpected response.')
      setBillingState(data)
      setBillingError('')
      return data
    } catch (caughtError) {
      setBillingState(null)
      setBillingError(caughtError?.message || 'Unable to verify workspace billing status.')
      throw caughtError
    } finally {
      if (showLoading) setBillingLoading(false)
    }
  }, [ownerShop])

  useEffect(() => {
    if (tabStorageKey) localStorage.setItem(tabStorageKey, tab)
  }, [tabStorageKey, tab])

  const [workerForm, setWorkerForm] = useState({
    id: null,
    name: '',
    mobile: '',
    pin: '',
    monthlySalary: '',
    pieceRate: '',
    isActive: true,
  })
  const [advanceForm, setAdvanceForm] = useState({
    workerId: '',
    date: getIndiaDate(),
    amount: '',
    note: '',
  })
  const [payoutForm, setPayoutForm] = useState({
    id: null,
    workerId: '',
    periodStart: currentMonth,
    periodEnd: currentMonth,
    payoutDate: today,
    amount: '',
    paymentMode: 'cash',
    note: '',
  })
  const [payoutSearch, setPayoutSearch] = useState('')
  const [payoutWorkerFilter, setPayoutWorkerFilter] = useState('all')
  const [payoutMonthFilter, setPayoutMonthFilter] = useState(currentMonth)
  const [payoutModeFilter, setPayoutModeFilter] = useState('all')
  const [payoutDateFilter, setPayoutDateFilter] = useState(today)
  const [payoutAmountMin, setPayoutAmountMin] = useState('')
  const [payoutAmountMax, setPayoutAmountMax] = useState('')
  const [payoutPage, setPayoutPage] = useState(1)
  const [slipBusyWorker, setSlipBusyWorker] = useState('')
  const [holidayForm, setHolidayForm] = useState({
    date: getIndiaDate(),
    title: '',
    isPaidHoliday: true,
  })
  const [gpsMessage, setGpsMessage] = useState('')
  const [gpsAccuracy, setGpsAccuracy] = useState(null)
  const [qrForm, setQrForm] = useState({ id: null, title: '', content: '' })
  const [attendanceForm, setAttendanceForm] = useState({
    id: null,
    workerId: '',
    date: getIndiaDate(),
    checkIn: '',
    checkOut: '',
    status: 'present',
    pieces: '0',
    overtimeMinutes: '0',
    autoClockOut: false,
  })

  useEffect(() => {
    let active = true
    async function load(showLoading = true) {
      if (!isSupabaseConfigured || !ownerShop?.id) {
        setLoading(false)
        return
      }
      if (showLoading) {
        setLoading(true)
        setError('')
      }
      try {
        const access = await refreshBilling(showLoading)
        if (!access?.operational_allowed) {
          if (showLoading) setLoading(false)
          return
        }
        const [year, month] = selectedMonth.split('-').map(Number)
        const monthStart = `${selectedMonth}-01`
        const monthEnd = `${selectedMonth}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
        const todayDate = getIndiaDate()
        if (!showLoading) {
          const refreshSelectedMonth = selectedMonth === todayDate.slice(0, 7)
          const [todayResult, attendanceRows, advanceRows, holidayRows, payoutRows] = await Promise.all([
            supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).eq('att_date', todayDate),
            refreshSelectedMonth
              ? fetchAllRows(() => supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).gte('att_date', monthStart).lte('att_date', monthEnd).order('att_date', { ascending: false }))
              : Promise.resolve(null),
            refreshSelectedMonth
              ? fetchAllRows(() => supabase.from('advances').select('*').eq('shop_id', ownerShop.id).gte('adv_date', monthStart).lte('adv_date', monthEnd).order('adv_date', { ascending: false }))
              : Promise.resolve(null),
            refreshSelectedMonth
              ? fetchAllRows(() => supabase.from('shop_holidays').select('*').eq('shop_id', ownerShop.id).gte('holiday_date', monthStart).lte('holiday_date', monthEnd).order('holiday_date'))
              : Promise.resolve(null),
            refreshSelectedMonth
              ? fetchAllRows(() => supabase.from('salary_payouts').select('*').eq('shop_id', ownerShop.id).gte('payout_date', monthStart).lte('payout_date', monthEnd).order('payout_date', { ascending: false }))
              : Promise.resolve(null),
          ])
          if (todayResult.error) throw todayResult.error
          if (!active) return
          setTodayAttendanceData(todayResult.data || [])
          if (refreshSelectedMonth) {
            setAttendance((current) => [
              ...current.filter((record) => record.att_date.slice(0, 7) !== selectedMonth),
              ...(attendanceRows || []),
            ].sort((a, b) => b.att_date.localeCompare(a.att_date)))
            setAdvances((current) => [
              ...current.filter((item) => item.adv_date.slice(0, 7) !== selectedMonth),
              ...(advanceRows || []),
            ].sort((a, b) => b.adv_date.localeCompare(a.adv_date)))
            setHolidays((current) => [
              ...current.filter((item) => item.holiday_date.slice(0, 7) !== selectedMonth),
              ...(holidayRows || []),
            ].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date)))
            setSalaryPayouts((current) => [
              ...current.filter((item) => item.payout_date.slice(0, 7) !== selectedMonth),
              ...(payoutRows || []),
            ].sort((a, b) => b.payout_date.localeCompare(a.payout_date)))
          }
          return
        }
        const [shopResult, workersResult, attendanceRows, advanceRows, holidayRows, qrResult, payoutRows, todayResult] =
          await Promise.all([
            supabase.from('shops').select('*').eq('id', ownerShop.id).single(),
            fetchAllRows(() => supabase.from('workers').select(workerColumns).eq('shop_id', ownerShop.id).order('name')),
            fetchAllRows(() => supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).lte('att_date', monthEnd).order('att_date', { ascending: false })),
            fetchAllRows(() => supabase.from('advances').select('*').eq('shop_id', ownerShop.id).lte('adv_date', monthEnd).order('adv_date', { ascending: false })),
            fetchAllRows(() => supabase.from('shop_holidays').select('*').eq('shop_id', ownerShop.id).lte('holiday_date', monthEnd).order('holiday_date')),
            supabase.from('qr_codes').select('*').eq('shop_id', ownerShop.id).order('created_at', { ascending: false }),
            fetchAllRows(() => supabase.from('salary_payouts').select('*').eq('shop_id', ownerShop.id).order('payout_date', { ascending: false })),
            supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).eq('att_date', todayDate),
          ])
        const failed = [shopResult.error, qrResult.error, todayResult.error].find(Boolean)
        if (failed) throw failed
        if (!active) return
        setShop(shopResult.data)
        localStorage.setItem('tallygo_shop_name', shopResult.data.shop_name)
        setWorkers(workersResult || [])
        setAttendance(attendanceRows || [])
        setTodayAttendanceData(todayResult.data || [])
        setAdvances(advanceRows || [])
        setHolidays(holidayRows || [])
        setSalaryPayouts(payoutRows || [])
        setQrCodes(qrResult.data || [])
      } catch (caughtError) {
        if (active) setError(caughtError?.message || 'Unable to load the workspace.')
      } finally {
        if (active && showLoading) setLoading(false)
      }
    }
    void load()
    const refreshInterval = window.setInterval(() => { void load(false) }, 60000)
    const refreshOnFocus = () => { void load(false) }
    window.addEventListener('focus', refreshOnFocus)
    return () => {
      active = false
      window.clearInterval(refreshInterval)
      window.removeEventListener('focus', refreshOnFocus)
    }
  }, [ownerShop?.id, selectedMonth, refreshBilling])

  useEffect(() => {
    let active = true
    if (tab !== 'attendance') return undefined
    async function signSelfies() {
      const paths = [...new Set(attendance.flatMap((record) => [record.selfie_path, record.selfie_out_path]).filter(Boolean))]
      if (!paths.length) {
        setSelfieUrls({})
        return
      }
      const results = await Promise.all(paths.map(async (path) => {
        const { data, error: signedUrlError } = await supabase.storage.from('selfies').createSignedUrl(path, 3600)
        if (signedUrlError) throw signedUrlError
        return [path, data.signedUrl]
      }))
      if (active) setSelfieUrls(Object.fromEntries(results))
    }
    signSelfies().catch((caughtError) => {
      if (active) setError(caughtError?.message || 'Unable to load attendance photos.')
    })
    return () => { active = false }
  }, [attendance, tab])

  useEffect(() => {
    let active = true
    if (!selectedQr?.content) return undefined
    import('qrcode')
      .then(({ default: qrGenerator }) => qrGenerator.toDataURL(
        selectedQr.content,
        { margin: 2, width: 280, errorCorrectionLevel: 'M' },
      ))
      .then((url) => {
        if (active) setQrImageState({ id: selectedQr.id, content: selectedQr.content, url })
      })
      .catch((caughtError) => {
        if (active) setError(caughtError?.message || 'Unable to generate this QR code.')
      })
    return () => { active = false }
  }, [selectedQr])

  async function saveShop(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const { error: updateError } = await supabase
        .from('shops')
        .update({
          shop_name: shop.shop_name,
          business_type: shop.business_type,
          shift_start: shop.shift_start || null,
          shift_end: shop.shift_end || null,
          shift_hours: Number(shop.shift_hours || 8),
          late_allowance_minutes: Number(shop.late_allowance_minutes ?? 30),
          overtime_grace_minutes: Number(shop.overtime_grace_minutes ?? 30),
          location_mode: shop.location_mode,
          salary_basis: shop.salary_basis,
          shop_lat: shop.shop_lat,
          shop_lng: shop.shop_lng,
        })
        .eq('id', ownerShop.id)
      if (updateError) throw updateError
      localStorage.setItem('tallygo_shop_name', shop.shop_name)
      await refreshAccount()
      setNotice('Shop settings saved.')
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save shop settings.')
    }
  }

  function setCurrentLocation() {
    setError('')
    setNotice('')
    setGpsAccuracy(null)
    if (!isMobileDevice()) {
      setGpsMessage('Open TallyGo on a mobile phone while standing inside the shop to set its GPS location.')
      return
    }
    setGpsMessage('Requesting precise mobile GPS location...')
    if (!navigator.geolocation) {
      setError('Location is not supported on this device.')
      setGpsMessage('')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setShop((current) => ({
          ...current,
          shop_lat: position.coords.latitude,
          shop_lng: position.coords.longitude,
        }))
        setGpsAccuracy(Math.round(position.coords.accuracy))
        setGpsMessage(`GPS coordinates ready (accuracy ${Math.round(position.coords.accuracy)} m).`)
      },
      (positionError) => {
        setGpsMessage('')
        setError(positionError.code === 1
          ? 'Allow location permission, then stand inside the shop and retry.'
          : 'Unable to get a precise GPS location. Move near the shop entrance and retry.')
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }

  async function saveWorker(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const { error: rpcError } = await supabase.rpc('upsert_worker', {
        p_worker_id: workerForm.id,
        p_name: workerForm.name,
        p_mobile: workerForm.mobile,
        p_pin: workerForm.pin,
        p_monthly_salary: Number(workerForm.monthlySalary || 0),
        p_piece_rate: Number(workerForm.pieceRate || 0),
        p_is_active: workerForm.isActive,
      })
      if (rpcError) throw rpcError
      setWorkerForm({ id: null, name: '', mobile: '', pin: '', monthlySalary: '', pieceRate: '', isActive: true })
      setNotice('Worker saved.')
      const { data, error: loadError } = await supabase.from('workers').select(workerColumns).eq('shop_id', ownerShop.id).order('name')
      if (loadError) throw loadError
      setWorkers(data || [])
      if (workerForm.id) {
        setSelectedWorker((current) => current?.id === workerForm.id
          ? data.find((worker) => worker.id === workerForm.id) || current
          : current)
      }
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save the worker.')
    }
  }

  function editWorker(worker) {
    setWorkerForm({
      id: worker.id,
      name: worker.name,
      mobile: worker.mobile,
      pin: '',
      monthlySalary: worker.monthly_salary,
      pieceRate: worker.piece_rate,
      isActive: worker.is_active,
    })
  }

  async function deactivateWorker(worker) {
    setConfirmRequest({
      title: 'Remove worker',
      message: `Remove ${worker.name} from the active roster? Attendance and payroll history will be retained.`,
      confirmLabel: 'Remove',
      onConfirm: async () => {
        setConfirmRequest(null)
        setError('')
        setNotice('')
        const { error: updateError } = await supabase
          .from('workers')
          .update({ is_active: false })
          .eq('id', worker.id)
          .eq('shop_id', ownerShop.id)
        if (updateError) {
          setError(updateError.message || 'Unable to remove the worker.')
          return
        }
        setWorkers((current) => current.map((item) => item.id === worker.id ? { ...item, is_active: false } : item))
        if (selectedWorker?.id === worker.id) setSelectedWorker(null)
        setNotice(`${worker.name} removed from the active roster. History is preserved.`)
      },
    })
  }

  function editAttendance(record) {
    setAttendanceForm({
      id: record.id,
      workerId: record.worker_id,
      date: record.att_date,
      checkIn: toLocalDateTimeValue(record.check_in_time),
      checkOut: toLocalDateTimeValue(record.check_out_time),
      status: record.status || 'present',
      pieces: String(record.pieces_done || 0),
      overtimeMinutes: String(record.overtime_minutes || 0),
      autoClockOut: Boolean(record.auto_clock_out),
    })
  }

  async function saveAttendance(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    const worker = workers.find((item) => item.id === attendanceForm.workerId)
    if (!worker) {
      setError('Select a worker for this attendance entry.')
      return
    }
    try {
      const [year, month] = attendanceForm.date.slice(0, 7).split('-').map(Number)
      const shiftStart = String(shop.shift_start || '09:00').slice(0, 5)
      const checkInTime = attendanceForm.checkIn
        ? indiaDateTimeToIso(attendanceForm.checkIn)
        : new Date(`${attendanceForm.date}T${shiftStart}:00+05:30`).toISOString()
      const checkOutTime = attendanceForm.checkOut
        ? indiaDateTimeToIso(attendanceForm.checkOut)
        : null
      const currentRecord = attendance.find((record) => record.id === attendanceForm.id)
      const isAutoClockOut = Boolean(
        attendanceForm.autoClockOut &&
        currentRecord?.auto_clock_out &&
        checkOutTime === currentRecord.check_out_time &&
        attendanceForm.status === 'present',
      )
      const earnings = attendanceForm.status === 'present' && checkOutTime
        ? calculateAttendanceEarnings({
          monthlySalary: worker.monthly_salary,
          salaryBasis: shop.salary_basis,
          year,
          month,
          shiftHours: Number(shop.shift_hours || 8),
          checkInTime,
          checkOutTime,
          attDate: attendanceForm.date,
          shiftStart: shop.shift_start,
          shiftEnd: shop.shift_end,
        })
        : {
          workedMinutes: null,
          earlyLeaveMinutes: 0,
          earnedAmount: attendanceForm.status === 'present'
            ? calculatePerDayRate(worker.monthly_salary, shop.salary_basis, year, month)
            : 0,
        }
      const overtimeMinutes = isAutoClockOut
        ? 0
        : checkOutTime
        ? calculateOvertimeMinutes(
          checkOutTime,
          attendanceForm.date,
          shop.shift_start,
          shop.shift_end,
          Number(shop.overtime_grace_minutes ?? 30),
        )
        : Math.max(0, Number(attendanceForm.overtimeMinutes || 0))
      const overtimeAmount = overtimeMinutes * calculatePerMinuteRate(
        worker.monthly_salary,
        shop.salary_basis,
        year,
        month,
        Number(shop.shift_hours || 8),
      )
      const values = {
        worker_id: worker.id,
        att_date: attendanceForm.date,
        check_in_time: checkInTime,
        check_out_time: checkOutTime,
        status: attendanceForm.status,
        pieces_done: Math.max(0, Number(attendanceForm.pieces || 0)),
        overtime_minutes: overtimeMinutes,
        overtime_amt: Math.round(overtimeAmount * 100) / 100,
        worked_minutes: earnings.workedMinutes,
        early_leave_minutes: earnings.earlyLeaveMinutes,
        earned_amount: Math.round(earnings.earnedAmount * 100) / 100,
        auto_clock_out: isAutoClockOut,
      }
      const result = attendanceForm.id
        ? await supabase.from('attendance').update(values).eq('id', attendanceForm.id).select('*').single()
        : await supabase.from('attendance').insert({ ...values, shop_id: ownerShop.id }).select('*').single()
      if (result.error) throw result.error
      setAttendance((current) => [
        result.data,
        ...current.filter((record) => record.id !== result.data.id),
      ].sort((a, b) => b.att_date.localeCompare(a.att_date)))
      setAttendanceForm({ id: null, workerId: '', date: getIndiaDate(), checkIn: '', checkOut: '', status: 'present', pieces: '0', overtimeMinutes: '0', autoClockOut: false })
      setNotice(`Attendance ${attendanceForm.id ? 'updated' : 'added'}.`)
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save attendance.')
    }
  }

  async function deleteAttendance(record) {
    const worker = workers.find((item) => item.id === record.worker_id)
    setConfirmRequest({
      title: 'Delete attendance',
      message: `Delete attendance for ${worker?.name || 'this worker'} on ${record.att_date}?`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirmRequest(null)
        const { error: deleteError } = await supabase.from('attendance').delete().eq('id', record.id)
        if (deleteError) {
          setError(deleteError.message || 'Unable to delete attendance.')
          return
        }
        setAttendance((current) => current.filter((item) => item.id !== record.id))
        setNotice('Attendance entry deleted.')
      },
    })
  }

  async function saveQrCode(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const values = { title: qrForm.title.trim(), content: qrForm.content.trim() }
      const result = qrForm.id
        ? await supabase.from('qr_codes').update(values).eq('id', qrForm.id).select('*').single()
        : await supabase.from('qr_codes').insert({ ...values, shop_id: ownerShop.id }).select('*').single()
      if (result.error) throw result.error
      setQrCodes((current) => [result.data, ...current.filter((item) => item.id !== result.data.id)])
      setSelectedQr(result.data)
      setQrForm({ id: null, title: '', content: '' })
      setNotice(`QR code ${qrForm.id ? 'updated' : 'created'}.`)
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save QR code.')
    }
  }

  async function deleteQrCode(qr) {
    setConfirmRequest({
      title: 'Delete QR code',
      message: `Delete QR code "${qr.title}"?`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirmRequest(null)
        const { error: deleteError } = await supabase.from('qr_codes').delete().eq('id', qr.id)
        if (deleteError) {
          setError(deleteError.message || 'Unable to delete QR code.')
          return
        }
        setQrCodes((current) => current.filter((item) => item.id !== qr.id))
        if (selectedQr?.id === qr.id) setSelectedQr(null)
        setNotice('QR code deleted.')
      },
    })
  }

  async function shareQrCode() {
    if (!selectedQr || !qrImage) return
    try {
      if (navigator.share) {
        const shareData = { title: selectedQr.title, text: selectedQr.content }
        if (typeof File === 'function') {
          const imageBlob = await (await fetch(qrImage)).blob()
          const imageFile = new File([imageBlob], 'tallygo-qr.png', { type: 'image/png' })
          if (navigator.canShare?.({ files: [imageFile] })) shareData.files = [imageFile]
        }
        await navigator.share(shareData)
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selectedQr.content)
        setNotice('QR content copied. Paste it into your preferred sharing app.')
      } else {
        throw new Error('Sharing is not supported on this device.')
      }
    } catch (caughtError) {
      if (caughtError?.name !== 'AbortError') setError(caughtError?.message || 'Unable to share this QR code.')
    }
  }

  async function saveOwnerProfile(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        email: profileForm.email.trim(),
        data: { full_name: profileForm.name.trim() },
      })
      if (updateError) throw updateError
      setNotice('Profile saved. Supabase may ask you to confirm an email change.')
      await refreshAccount()
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save owner profile.')
    }
  }

  async function saveAdvance(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      if (!advanceForm.workerId || !advanceForm.amount) throw new Error('Select a worker and enter an advance amount.')
      const { data, error: insertError } = await supabase.from('advances').insert({
        shop_id: ownerShop.id,
        worker_id: advanceForm.workerId,
        adv_date: advanceForm.date,
        amount: Number(advanceForm.amount),
        note: advanceForm.note || null,
      }).select('*').single()
      if (insertError) throw insertError
      setAdvances((current) => [data, ...current].sort((a, b) => b.adv_date.localeCompare(a.adv_date)))
      setAdvanceForm({ workerId: '', date: getIndiaDate(), amount: '', note: '' })
      setNotice('Advance saved.')
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save the advance.')
    }
  }

  function resetPayoutForm() {
    setPayoutForm({
      id: null,
      workerId: '',
      periodStart: selectedMonth,
      periodEnd: selectedMonth,
      payoutDate: getIndiaDate(),
      amount: '',
      paymentMode: 'cash',
      note: '',
    })
  }

  async function saveSalaryPayout(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      if (!payoutForm.workerId || !payoutForm.amount) throw new Error('Select a worker and enter a payout amount.')
      if (payoutForm.periodEnd < payoutForm.periodStart) throw new Error('The covered end month must be on or after the start month.')
      const values = {
        period_start: `${payoutForm.periodStart}-01`,
        period_end: `${payoutForm.periodEnd}-01`,
        payout_date: payoutForm.payoutDate,
        amount: Number(payoutForm.amount),
        payment_mode: payoutForm.paymentMode,
        note: payoutForm.note.trim() || null,
      }
      const result = payoutForm.id
        ? await supabase.from('salary_payouts').update(values).eq('id', payoutForm.id).select('*').single()
        : await supabase.from('salary_payouts').insert({
          ...values,
          shop_id: ownerShop.id,
          worker_id: payoutForm.workerId,
        }).select('*').single()
      if (result.error) throw result.error
      setSalaryPayouts((current) => [
        result.data,
        ...current.filter((item) => item.id !== result.data.id),
      ].sort((a, b) => b.payout_date.localeCompare(a.payout_date)))
      resetPayoutForm()
      setNotice(`Salary payout ${payoutForm.id ? 'updated' : 'recorded'}.`)
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save the salary payout.')
    }
  }

  function editSalaryPayout(payout) {
    setPayoutForm({
      id: payout.id,
      workerId: payout.worker_id,
      periodStart: payout.period_start.slice(0, 7),
      periodEnd: payout.period_end.slice(0, 7),
      payoutDate: payout.payout_date,
      amount: String(payout.amount),
      paymentMode: payout.payment_mode,
      note: payout.note || '',
    })
  }

  async function deleteSalaryPayout(payout) {
    const worker = workers.find((item) => item.id === payout.worker_id)
    setConfirmRequest({
      title: 'Delete salary payout',
      message: `Delete the ${formatMoney(payout.amount)} salary payout for ${worker?.name || 'this worker'}? The ledger balance will be recalculated.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirmRequest(null)
        setError('')
        try {
          const { error: deleteError } = await supabase.from('salary_payouts').delete().eq('id', payout.id)
          if (deleteError) throw deleteError
          setSalaryPayouts((current) => current.filter((item) => item.id !== payout.id))
          if (payoutForm.id === payout.id) resetPayoutForm()
          setNotice('Salary payout deleted and ledger recalculated.')
        } catch (caughtError) {
          setError(caughtError?.message || 'Unable to delete the salary payout.')
        }
      },
    })
  }

  function whatsAppLink(row) {
    const mobile = String(row.worker.mobile || '').replace(/\D/g, '')
    const number = mobile.length === 10 ? `91${mobile}` : mobile
    if (!/^\d{11,15}$/.test(number)) throw new Error('This worker does not have a valid mobile number for WhatsApp.')
    const message = `TallyGo salary statement for ${monthLabel}: earned ${formatMoney(row.grossEarnings)}, salary paid ${formatMoney(row.totalSalaryPaid)}, advances ${formatMoney(row.cumulativeAdvances)}, pending balance ${formatMoney(row.net)}.`
    return `https://wa.me/${number}?text=${encodeURIComponent(message)}`
  }

  function openWorkerWhatsApp(row) {
    setError('')
    try {
      window.open(whatsAppLink(row), '_blank', 'noopener,noreferrer')
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to open the worker WhatsApp chat.')
    }
  }

  async function createSalarySlip(row) {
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
    pdf.text(String(shop.shop_name || 'TallyGo Workspace').slice(0, 50), margin, 15)
    pdf.setFontSize(10)
    pdf.setFont('helvetica', 'normal')
    pdf.text('SALARY & LEDGER STATEMENT', margin, 24)
    pdf.text(`${monthLabel}  ·  Statement date ${getIndiaDate()}`, margin, 31)
    y = 48

    const section = (title) => {
      pdf.setTextColor(...navy)
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(11)
      pdf.text(title, margin, y)
      y += 6
      pdf.setDrawColor(220, 226, 234)
      pdf.line(margin, y, pageWidth - margin, y)
      y += 6
    }
    const line = (label, value, x, atY, width = contentWidth) => {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(9)
      pdf.setTextColor(100, 116, 139)
      pdf.text(label, x, atY)
      pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(30, 41, 59)
      pdf.text(String(value), x + width, atY, { align: 'right' })
    }
    const ensureSpace = (height) => {
      if (y + height > 280) {
        pdf.addPage()
        y = 20
      }
    }
    const money = (value) => `INR ${Number(value || 0).toFixed(2)}`
    const statementEnd = `${selectedMonth}-${String(daysInMonth).padStart(2, '0')}`
    const statementCutoff = getIndiaDate() < statementEnd ? getIndiaDate() : statementEnd
    const advancesToDate = advances
      .filter((item) => item.worker_id === row.worker.id && item.adv_date <= statementCutoff)
      .sort((a, b) => a.adv_date.localeCompare(b.adv_date))
    const payoutsToDate = salaryPayouts
      .filter((item) => item.worker_id === row.worker.id && item.payout_date <= statementCutoff)
      .sort((a, b) => a.payout_date.localeCompare(b.payout_date))

    pdf.setTextColor(30, 41, 59)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(13)
    pdf.text(String(row.worker.name).slice(0, 60), margin, y)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(100, 116, 139)
    pdf.text(`Mobile: ${row.worker.mobile || 'Not provided'}`, margin, y + 6)
    pdf.text(`Salary basis: ${shop.salary_basis === 'actual' ? 'Actual month days' : 'Fixed 30 days'}`, pageWidth - margin, y + 6, { align: 'right' })
    y += 17

    section('LEDGER SUMMARY')
    const summary = [
      ['Current-period earnings', money(row.grossEarnings)],
      ['Carry-forward balance', money(row.carryForward)],
      ['Advances this month', money(row.totalAdvances)],
      ['Total advances to date', money(row.cumulativeAdvances)],
      ['Salary paid this month', money(row.salaryPaid)],
      ['Cumulative salary paid', money(row.totalSalaryPaid)],
      ['Net pending / outstanding', money(row.net)],
    ]
    for (let index = 0; index < summary.length; index += 2) {
      line(summary[index][0], summary[index][1], margin, y, contentWidth / 2 - 4)
      if (summary[index + 1]) line(summary[index + 1][0], summary[index + 1][1], pageWidth / 2 + 2, y, contentWidth / 2 - 4)
      y += 7
    }
    y += 3

    section('ATTENDANCE & EARNINGS')
    const attendanceSummary = [
      ['Present days', row.presentDays],
      ['Paid holidays', row.paidHolidays],
      ['Half days', row.halfDays],
      ['Worked duration', formatDuration(row.workedMinutes)],
      ['Early going', `${row.earlyGoingCount} times · ${formatDuration(row.earlyLeaveMinutes)}`],
      ['Early-going earnings impact', money(row.earlyGoingImpact)],
      ['Overtime', `${formatDuration(row.overtimeMinutes)} (${row.overtimeMinutes} min) · ${money(row.overtime)}`],
      ['Pieces earnings', money(row.pieceEarnings)],
      ['Earned salary (attendance)', money(row.earnedSalary)],
    ]
    for (let index = 0; index < attendanceSummary.length; index += 2) {
      ensureSpace(9)
      line(attendanceSummary[index][0], attendanceSummary[index][1], margin, y, contentWidth / 2 - 4)
      if (attendanceSummary[index + 1]) line(attendanceSummary[index + 1][0], attendanceSummary[index + 1][1], pageWidth / 2 + 2, y, contentWidth / 2 - 4)
      y += 7
    }

    section('LAST SALARY PAYOUT')
    if (row.lastPayout) {
      const lastPayoutPeriod = `${row.lastPayout.period_start.slice(0, 7)}${row.lastPayout.period_end !== row.lastPayout.period_start ? ` – ${row.lastPayout.period_end.slice(0, 7)}` : ''}`
      line('Date / period', `${row.lastPayout.payout_date} · ${lastPayoutPeriod}`, margin, y)
      y += 7
      line('Amount / mode', `${money(row.lastPayout.amount)} · ${row.lastPayout.payment_mode.toUpperCase()}`, margin, y)
      y += 8
    } else {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(9)
      pdf.setTextColor(100, 116, 139)
      pdf.text('No salary payout recorded through this statement period.', margin, y)
      y += 8
    }

    const drawTransactions = (title, items, dateKey, amountLabel) => {
      ensureSpace(18)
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
        const payoutPeriod = item.period_start
          ? `${item.period_start.slice(0, 7)}${item.period_end !== item.period_start ? ` – ${item.period_end.slice(0, 7)}` : ''}`
          : ''
        const note = String(item.payment_mode
          ? `${item.payment_mode.toUpperCase()} · ${payoutPeriod}${item.note ? ` · ${item.note}` : ''}`
          : item.note || '—')
        const wrappedNote = pdf.splitTextToSize(note, contentWidth - 64)
        const rowHeight = Math.max(7, wrappedNote.length * 4)
        ensureSpace(rowHeight + 2)
        pdf.setFont('helvetica', 'normal')
        pdf.setFontSize(8)
        pdf.setTextColor(71, 85, 105)
        pdf.text(item[dateKey], margin, y)
        pdf.text(wrappedNote, margin + 32, y)
        pdf.setFont('helvetica', 'bold')
        pdf.setTextColor(30, 41, 59)
        pdf.text(`${amountLabel} ${Number(item.amount).toFixed(2)}`, pageWidth - margin, y, { align: 'right' })
        y += rowHeight + 2
      })
      y += 3
    }
    drawTransactions('ITEMIZED ADVANCES', advancesToDate, 'adv_date', 'INR')
    drawTransactions('SALARY PAYOUT HISTORY', payoutsToDate, 'payout_date', 'INR')

    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    pdf.setTextColor(148, 163, 184)
    pdf.text('Generated by TallyGo · Attendance and amounts are based on recorded shop data.', margin, 289)
    return pdf
  }

  async function downloadSalarySlip(row) {
    setError('')
    setNotice('')
    setSlipBusyWorker(row.worker.id)
    try {
      const pdf = await createSalarySlip(row)
      pdf.save(`tallygo-salary-${row.worker.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${selectedMonth}.pdf`)
      setNotice(`Salary PDF downloaded for ${row.worker.name}.`)
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to create the salary PDF.')
    } finally {
      setSlipBusyWorker('')
    }
  }

  async function shareSalarySlip(row) {
    setError('')
    setNotice('')
    setSlipBusyWorker(row.worker.id)
    try {
      const pdf = await createSalarySlip(row)
      const blob = pdf.output('blob')
      const file = new File([blob], `tallygo-salary-${selectedMonth}.pdf`, { type: 'application/pdf' })
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${shop.shop_name || 'TallyGo'} salary statement`,
          text: `${row.worker.name} · ${monthLabel} · Pending ${formatMoney(row.net)}`,
        })
        setNotice('Salary PDF shared.')
      } else {
        pdf.save(`tallygo-salary-${row.worker.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${selectedMonth}.pdf`)
        setNotice('PDF downloaded. Open WhatsApp for this worker to send the statement.')
      }
    } catch (caughtError) {
      if (caughtError?.name !== 'AbortError') setError(caughtError?.message || 'Unable to share the salary PDF.')
    } finally {
      setSlipBusyWorker('')
    }
  }

  async function prepareHolidays() {
    setError('')
    setNotice('')
    try {
      const { error: rpcError } = await supabase.rpc('prepare_shop_holidays', { p_days_ahead: 365 })
      if (rpcError) throw rpcError
      setNotice('Sundays and existing holidays prepared.')
      const { data, error: loadError } = await supabase.from('shop_holidays').select('*').eq('shop_id', ownerShop.id).order('holiday_date')
      if (loadError) throw loadError
      setHolidays(data || [])
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to prepare holidays.')
    }
  }

  async function addHoliday(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const { error: insertError } = await supabase.from('shop_holidays').insert({
        shop_id: ownerShop.id,
        holiday_date: holidayForm.date,
        title: holidayForm.title.trim(),
        is_paid_holiday: holidayForm.isPaidHoliday,
      })
      if (insertError) throw insertError
      setHolidayForm({ date: getIndiaDate(), title: '', isPaidHoliday: true })
      setNotice('Holiday added.')
      const { data, error: loadError } = await supabase.from('shop_holidays').select('*').eq('shop_id', ownerShop.id).order('holiday_date')
      if (loadError) throw loadError
      setHolidays(data || [])
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to add the holiday.')
    }
  }

  async function toggleHoliday(holiday) {
    setError('')
    try {
      const { error: updateError } = await supabase
        .from('shop_holidays')
        .update({ is_paid_holiday: !holiday.is_paid_holiday })
        .eq('id', holiday.id)
      if (updateError) throw updateError
      setHolidays((current) => current.map((item) => (
        item.id === holiday.id ? { ...item, is_paid_holiday: !item.is_paid_holiday } : item
      )))
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to update holiday.')
    }
  }

  async function logout() {
    setError('')
    try {
      await logoutOwner()
      navigate('/owner/login', { replace: true })
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to logout.')
    }
  }

  const payrollRows = useMemo(() => {
    const asOfDate = getIndiaDate()
    return workers.map((worker) => {
      const monthAttendance = attendance.filter((item) => (
        item.worker_id === worker.id &&
        item.att_date.slice(0, 7) === selectedMonth &&
        item.att_date <= asOfDate
      ))
      const presentRecords = monthAttendance.filter((item) => item.status === 'present')
      const ledger = calculateWorkerSalaryLedger({
        worker,
        attendanceRecords: attendance,
        advances,
        payouts: salaryPayouts,
        holidays,
        salaryBasis: shop.salary_basis,
        shiftStart: shop.shift_start,
        shiftEnd: shop.shift_end,
        shiftHours: Number(shop.shift_hours || 8),
        year,
        month,
        asOfDate,
      })
      const autoClockOutCount = presentRecords.filter((item) => item.auto_clock_out).length
      const lateMinutes = monthAttendance.reduce((sum, item) => (
        sum + calculateLateMinutes(
          item.check_in_time,
          item.att_date,
          shop.shift_start,
          Number(shop.late_allowance_minutes ?? 30),
        )
      ), 0)
      const perDay = calculatePerDayRate(worker.monthly_salary, shop.salary_basis, year, month)
      const perMinute = calculatePerMinuteRate(worker.monthly_salary, shop.salary_basis, year, month, Number(shop.shift_hours || 8))
      return {
        worker,
        presentDays: ledger.presentDays,
        paidHolidays: ledger.paidHolidays,
        presentEarnings: ledger.presentEarnings,
        earnedSalary: ledger.earnedSalary,
        workedMinutes: ledger.workedMinutes,
        earlyLeaveMinutes: ledger.earlyLeaveMinutes,
        earlyGoingCount: ledger.earlyGoingCount,
        earlyGoingImpact: ledger.earlyGoingImpact,
        halfDays: ledger.halfDays,
        autoClockOutCount,
        workerPieces: ledger.workerPieces,
        pieceEarnings: ledger.pieceEarnings,
        overtime: ledger.overtimeAmount,
        overtimeMinutes: ledger.overtimeMinutes,
        lateMinutes,
        totalAdvances: ledger.advances,
        cumulativeAdvances: ledger.cumulativeAdvances,
        carryForward: ledger.carryForward,
        salaryPaid: ledger.salaryPaid,
        totalSalaryPaid: ledger.totalSalaryPaid,
        grossEarnings: ledger.grossEarnings,
        lastPayout: ledger.lastPayout,
        net: ledger.currentBalance,
        perDay,
        perMinute,
      }
    })
  }, [workers, attendance, holidays, advances, salaryPayouts, shop.salary_basis, shop.shift_start, shop.shift_end, shop.shift_hours, shop.late_allowance_minutes, selectedMonth, year, month])

  const todayAttendance = todayAttendanceData
  const presentToday = todayAttendance.filter((item) => item.status === 'present').length
  const lateToday = todayAttendance.filter((item) => calculateLateMinutes(
    item.check_in_time,
    item.att_date,
    shop.shift_start,
    Number(shop.late_allowance_minutes ?? 30),
  ) > 0).length
  const absentToday = Math.max(0, workers.filter((worker) => worker.is_active).length - presentToday)
  const autoClockOutsToday = todayAttendance.filter((item) => item.auto_clock_out).length
  const monthlyAdvances = advances
    .filter((item) => item.adv_date.slice(0, 7) === selectedMonth && item.adv_date <= today)
    .reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const monthlyPayouts = salaryPayouts
    .filter((item) => item.payout_date.slice(0, 7) === selectedMonth && item.payout_date <= today)
    .reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const workerDetail = selectedWorker
    ? payrollRows.find((row) => row.worker.id === selectedWorker.id)
    : null
  const daysInMonth = new Date(year, month, 0).getDate()
  const calendarDays = Array.from({ length: daysInMonth }, (_, index) => {
    const day = String(index + 1).padStart(2, '0')
    return `${selectedMonth}-${day}`
  })
  const attendanceRows = attendance.filter((record) => {
    const worker = workers.find((entry) => entry.id === record.worker_id)
    const query = attendanceSearch.trim().toLowerCase()
    const matchesSearch = !query || `${worker?.name || ''} ${worker?.mobile || ''} ${record.att_date} ${record.status} ${record.auto_clock_out ? 'auto clock-out missed' : ''} ${record.check_in_time || ''} ${record.check_out_time || ''} ${record.earned_amount || 0} ${record.overtime_amt || 0}`.toLowerCase().includes(query)
    return (
    record.att_date.slice(0, 7) === selectedMonth &&
    (!attendanceDateFilter || record.att_date === attendanceDateFilter) &&
    (attendanceTypeFilter === 'all' || (attendanceTypeFilter === 'auto' && record.auto_clock_out)) &&
    matchesAmountRange(getAttendanceNet(record, worker), attendanceAmountMin, attendanceAmountMax) &&
    matchesSearch
    )
  })

  const filteredPayouts = salaryPayouts.filter((payout) => {
    const worker = workers.find((item) => item.id === payout.worker_id)
    const query = payoutSearch.trim().toLowerCase()
    const matchesSearch = !query || `${worker?.name || ''} ${worker?.mobile || ''} ${payout.note || ''} ${payout.payment_mode} ${payout.amount} ${payout.payout_date} ${payout.period_start} ${payout.period_end}`.toLowerCase().includes(query)
    const matchesWorker = payoutWorkerFilter === 'all' || payout.worker_id === payoutWorkerFilter
    const matchesMode = payoutModeFilter === 'all' || payout.payment_mode === payoutModeFilter
    const matchesDate = !payoutDateFilter || payout.payout_date === payoutDateFilter
    const matchesMonth = !payoutMonthFilter || (
      payout.payout_date.slice(0, 7) === payoutMonthFilter ||
      (payout.period_start.slice(0, 7) <= payoutMonthFilter && payout.period_end.slice(0, 7) >= payoutMonthFilter)
    )
    return matchesSearch && matchesWorker && matchesMode && matchesMonth && matchesDate &&
      matchesAmountRange(payout.amount, payoutAmountMin, payoutAmountMax)
  })
  const filteredWorkers = workers.filter((worker) => (
    `${worker.name} ${worker.mobile}`.toLowerCase().includes(workerSearch.trim().toLowerCase()) &&
    matchesAmountRange(worker.monthly_salary, workerAmountMin, workerAmountMax)
  ))
  const filteredAdvances = advances.filter((advance) => {
    const worker = workers.find((entry) => entry.id === advance.worker_id)
    const query = advanceSearch.trim().toLowerCase()
    return (!advanceDateFilter || advance.adv_date === advanceDateFilter) &&
      (!query || `${worker?.name || ''} ${worker?.mobile || ''} ${advance.adv_date} ${advance.note || ''} ${advance.amount}`.toLowerCase().includes(query)) &&
      matchesAmountRange(advance.amount, advanceAmountMin, advanceAmountMax)
  })
  const filteredHolidays = holidays.filter((holiday) => (
    (!holidayDateFilter || holiday.holiday_date === holidayDateFilter) &&
    `${holiday.title} ${holiday.holiday_date} ${holiday.is_paid_holiday ? 'paid' : 'working'}`.toLowerCase().includes(holidaySearch.trim().toLowerCase())
  ))
  const filteredQrCodes = qrCodes.filter((qr) => (
    `${qr.title} ${qr.content}`.toLowerCase().includes(qrSearch.trim().toLowerCase())
  ))
  const filteredPayrollRows = payrollRows.filter((row) => (
    `${row.worker.name} ${row.worker.mobile}`.toLowerCase().includes(payrollSearch.trim().toLowerCase()) &&
    matchesAmountRange(row.net, payrollAmountMin, payrollAmountMax)
  ))
  const pagedWorkers = paginateItems(filteredWorkers, workerPage, listPageSize)
  const pagedAttendance = paginateItems(attendanceRows, attendancePage, listPageSize)
  const pagedAdvances = paginateItems(filteredAdvances, advancePage, listPageSize)
  const pagedPayouts = paginateItems(filteredPayouts, payoutPage, listPageSize)
  const pagedHolidays = paginateItems(filteredHolidays, holidayPage, listPageSize)
  const pagedQrCodes = paginateItems(filteredQrCodes, qrPage, listPageSize)
  const pagedPayrollRows = paginateItems(filteredPayrollRows, payrollPage, listPageSize)

  function downloadPayrollCsv() {
    const header = ['Worker', 'Mobile', 'Present Days', 'Paid Holidays', 'Half Days', 'Late Duration', 'Worked Duration', 'Early Going Count', 'Early Leave Duration', 'Early Going Earnings Impact', 'Earned Salary', 'Auto Clock-Outs', 'Per Day', 'Per Minute', 'Pieces', 'Overtime Duration', 'Overtime Pay', 'Carry Forward', 'Advances This Month', 'Salary Paid This Month', 'Cumulative Salary Paid', 'Net Outstanding']
    const rows = payrollRows.map(({ worker, presentDays, paidHolidays, halfDays, lateMinutes, workedMinutes, earlyGoingCount, earlyLeaveMinutes, earlyGoingImpact, earnedSalary, autoClockOutCount, perDay, perMinute, workerPieces, overtimeMinutes, overtime, carryForward, totalAdvances, salaryPaid, totalSalaryPaid, net }) => [
      worker.name, worker.mobile, presentDays, paidHolidays, halfDays, formatDuration(lateMinutes), formatDuration(workedMinutes), earlyGoingCount, formatDuration(earlyLeaveMinutes), earlyGoingImpact.toFixed(2), earnedSalary.toFixed(2), autoClockOutCount, perDay.toFixed(2), perMinute.toFixed(4), workerPieces, formatDuration(overtimeMinutes), overtime.toFixed(2), carryForward.toFixed(2), totalAdvances.toFixed(2), salaryPaid.toFixed(2), totalSalaryPaid.toFixed(2), net.toFixed(2),
    ])
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `tallygo-payroll-${selectedMonth}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  function getAttendanceNet(record, worker) {
    if (!worker) return 0
    const perDay = calculatePerDayRate(worker.monthly_salary, shop.salary_basis, year, month)
    const advancesForDay = advances
      .filter((advance) => advance.worker_id === worker.id && advance.adv_date === record.att_date)
      .reduce((sum, advance) => sum + Number(advance.amount || 0), 0)
    return (record.status === 'present' ? Number(record.earned_amount ?? perDay) : 0) +
      Number(record.pieces_done || 0) * Number(worker.piece_rate || 0) +
      (record.auto_clock_out ? 0 : Number(record.overtime_amt || 0)) -
      advancesForDay
  }

  const perDayPreview = calculatePerDayRate(
    Number(workerForm.monthlySalary || 0),
    shop.salary_basis,
    year,
    month,
  )
  const perHourPreview = Number(shop.shift_hours || 8) > 0
    ? perDayPreview / Number(shop.shift_hours || 8)
    : 0
  const perMinutePreview = perHourPreview / 60

  const dashboardPopupRows = (() => {
    if (dashboardPopup === 'workers') return workers.filter((worker) => worker.is_active).map((worker) => ({
      id: worker.id,
      primary: worker.name,
      secondary: worker.mobile,
      value: formatMoney(worker.monthly_salary),
    }))
    if (dashboardPopup === 'present') return todayAttendanceData.filter((item) => item.status === 'present').map((item) => {
      const worker = workers.find((entry) => entry.id === item.worker_id)
      return { id: item.id, primary: worker?.name || 'Worker', secondary: `${item.att_date} · In ${formatAttendanceTime(item.check_in_time, item.att_date)}`, value: item.check_out_time ? `Out ${formatAttendanceTime(item.check_out_time, item.att_date)}` : 'Present' }
    })
    if (dashboardPopup === 'absent') {
      const presentIds = new Set(todayAttendanceData.filter((item) => item.status === 'present').map((item) => item.worker_id))
      return workers.filter((worker) => worker.is_active && !presentIds.has(worker.id)).map((worker) => ({
        id: worker.id, primary: worker.name, secondary: worker.mobile, value: 'Absent',
      }))
    }
    if (dashboardPopup === 'late') return todayAttendanceData.filter((item) => calculateLateMinutes(item.check_in_time, item.att_date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30)) > 0).map((item) => {
      const worker = workers.find((entry) => entry.id === item.worker_id)
      const minutes = calculateLateMinutes(item.check_in_time, item.att_date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30))
      return { id: item.id, primary: worker?.name || 'Worker', secondary: `In ${formatAttendanceTime(item.check_in_time, item.att_date)} · ${item.att_date}`, value: formatDuration(minutes) }
    })
    if (dashboardPopup === 'missed') return todayAttendanceData.filter((item) => item.auto_clock_out).map((item) => {
      const worker = workers.find((entry) => entry.id === item.worker_id)
      return { id: item.id, primary: worker?.name || 'Worker', secondary: item.att_date, value: 'Auto clock-out' }
    })
    if (dashboardPopup === 'advances') return advances.filter((item) => item.adv_date.slice(0, 7) === selectedMonth && item.adv_date <= today).map((item) => {
      const worker = workers.find((entry) => entry.id === item.worker_id)
      return { id: item.id, primary: worker?.name || 'Worker', secondary: `${item.adv_date}${item.note ? ` · ${item.note}` : ''}`, value: formatMoney(item.amount) }
    })
    if (dashboardPopup === 'payouts') return salaryPayouts.filter((item) => item.payout_date.slice(0, 7) === selectedMonth && item.payout_date <= today).map((item) => {
      const worker = workers.find((entry) => entry.id === item.worker_id)
      return { id: item.id, primary: worker?.name || 'Worker', secondary: `${item.payout_date}${item.note ? ` · ${item.note}` : ''} · ${item.payment_mode || 'cash'}`, value: formatMoney(item.amount) }
    })
    return []
  })()

  const dashboardPopupTitles = {
    workers: 'Active workers',
    present: 'Present today',
    absent: 'Absent today',
    late: 'Late arrivals',
    missed: 'Missed clock-outs',
    advances: `Advances · ${monthLabel}`,
    payouts: `Salary payouts · ${monthLabel}`,
  }

  const reminderDismissalKey = ownerShop?.id ? getExpiryReminderDismissalKey(ownerShop.id, today) : ''
  const trialWarningDismissalKey = ownerShop?.id ? getTrialWarningDismissalKey(ownerShop.id) : ''
  const autoEntryPopup = !billingLoading && billingState && ownerShop?.id
    ? getOwnerEntryPopup(billingState, {
      expiryReminderDismissed: localStorage.getItem(reminderDismissalKey) === '1'
        || dismissedExpiryReminderKey === reminderDismissalKey,
      trialWarningDismissed: localStorage.getItem(trialWarningDismissalKey) === '1'
        || dismissedTrialWarningKey === trialWarningDismissalKey,
    })
    : null
  const expiredPopupKey = `${billingState?.current_period_end || ''}:${billingState?.trial_ends_at || ''}`
  const entryPopup = resolveOwnerEntryPopup(billingState, {
    autoPopup: autoEntryPopup,
    dashboardEntry: tab === 'dashboard',
    expiredDismissed: dismissedExpiredPopupKey === expiredPopupKey,
  })

  function dismissEntryPopup() {
    if (entryPopup === 'trial-payment-reminder') {
      localStorage.setItem(getTrialWarningDismissalKey(ownerShop.id), '1')
      setDismissedTrialWarningKey(trialWarningDismissalKey)
    }
    if (entryPopup === 'expiry-reminder') {
      localStorage.setItem(getExpiryReminderDismissalKey(ownerShop.id, today), '1')
      setDismissedExpiryReminderKey(reminderDismissalKey)
    }
    if (entryPopup === 'expired') setDismissedExpiredPopupKey(expiredPopupKey)
  }

  function continueToSubscription() {
    if (entryPopup === 'trial-payment-reminder') {
      localStorage.setItem(getTrialWarningDismissalKey(ownerShop.id), '1')
      setDismissedTrialWarningKey(trialWarningDismissalKey)
    }
    if (entryPopup === 'expiry-reminder') {
      localStorage.setItem(getExpiryReminderDismissalKey(ownerShop.id, today), '1')
      setDismissedExpiryReminderKey(reminderDismissalKey)
    }
    setTab('subscription')
  }

  function continueToPaymentForm() {
    setDismissedExpiredPopupKey(expiredPopupKey)
    setOpenPaymentFormRequest((request) => request + 1)
  }

  const entryPopupModal = (
    <OwnerBillingEntryModal
      type={entryPopup}
      state={billingState}
      onClose={dismissEntryPopup}
      onContinue={entryPopup === 'expired' ? continueToPaymentForm : continueToSubscription}
    />
  )
  const scheduledShiftHours = getShiftDurationHours(shop.shift_start, shop.shift_end)
  const payrollShiftHours = Number(shop.shift_hours)
  const shiftHoursNeedReview = hasShiftHoursMismatch(shop.shift_start, shop.shift_end, shop.shift_hours)

  if (billingLoading) {
    return <LoadingScreen title="Checking your subscription" description="Verifying workspace access and billing status." />
  }

  if (billingError || !billingState) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <section className="w-full max-w-lg rounded-card border border-amber-200 bg-white p-5 shadow-card sm:p-7">
          <h1 className="font-heading text-xl font-bold text-obsidian">Unable to verify subscription</h1>
          <p className="mt-2 text-sm text-slate-600">{billingError || 'Billing status is unavailable; workspace operations are paused for safety.'}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={() => { void refreshBilling(true).catch(() => {}) }}>Retry</button>
            <button type="button" className="btn-secondary min-h-10 px-4" onClick={logout}>Logout</button>
          </div>
          <ErrorSupportCard compact errorCode="BILLING_STATUS_UNAVAILABLE" orgName={ownerShop?.shop_name} planStatus={billingState?.effective_status || billingState?.billing_status} />
          <SupportHubTrigger className="mt-3" onClick={openSupportHub} />
        </section>
        <SupportHub open={supportOpen} onClose={closeSupportHub} orgName={ownerShop?.shop_name} planStatus={billingState?.effective_status || billingState?.billing_status} />
      </main>
    )
  }

  if (billingState.blocked || billingState.billing_only) {
    return (
      <>
        <OwnerBilling
          key={openPaymentFormRequest}
          state={billingState}
          shopId={ownerShop.id}
          orgName={shop.shop_name}
          onRefresh={() => refreshBilling()}
          onOpenSupport={openSupportHub}
          onLogout={logout}
          showLogout
          mode="page"
          openPaymentFormRequest={openPaymentFormRequest}
        />
        <SupportHub open={supportOpen} onClose={closeSupportHub} orgName={ownerShop?.shop_name} planStatus={billingState?.effective_status || billingState?.billing_status} />
        {entryPopupModal}
      </>
    )
  }

  if (loading) {
    return <LoadingScreen title="Preparing your workspace" description="Loading your attendance, payroll and team data." />
  }

  return (
    <main className="owner-dashboard-shell flex h-screen flex-col overflow-hidden bg-canvas">
      <div className="flex min-h-0 w-full flex-1 overflow-hidden">
        {moreMounted && <button className={`mobile-sidebar-backdrop fixed inset-0 z-40 bg-obsidian/35 lg:hidden ${moreOpen ? 'is-open' : 'is-closing'}`} aria-label="Close navigation" onClick={() => setMoreOpen(false)} />}
        <aside
          inert={moreMounted && !moreOpen}
          aria-hidden={moreMounted && !moreOpen ? true : undefined}
          className={`${moreMounted ? 'fixed inset-y-0 left-0 z-[60] block w-[min(15rem,calc(100vw-1rem))] shadow-2xl' : 'hidden'} dashboard-sidebar mobile-sidebar-panel fixed inset-y-0 left-0 bg-[var(--sidebar-surface)] shadow-[8px_0_30px_rgba(27,52,111,0.06)] transition-[width] lg:z-40 lg:block lg:h-screen ${moreOpen ? 'is-open' : 'is-closing'} ${sidebarCollapsed ? 'dashboard-sidebar-collapsed lg:w-[76px]' : 'lg:w-60'}`}
        >
          <div className="dashboard-sidebar-content flex h-full flex-col overflow-hidden px-3 pb-3">
            <div className="dashboard-sidebar-header owner-dashboard-sidebar-header relative mb-4 flex min-h-14 min-w-0 items-center gap-2 px-2 py-3">
              <button type="button" className={`owner-sidebar-toggle relative left-auto hidden h-9 w-9 shrink-0 place-items-center rounded-control text-slate-600 transition hover:bg-cobalt/10 hover:text-cobalt lg:grid ${sidebarCollapsed ? 'lg:absolute lg:left-1/2 lg:ml-[-18px]' : ''}`} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
                <Icon name="sidebar" size={19} />
              </button>
              <div className={`relative min-w-0 flex-1 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                <h1 className="owner-sidebar-workspace-name line-clamp-2 break-words font-heading text-sm font-bold leading-5 text-obsidian sm:text-base">{shop.shop_name || 'Your Workspace'}</h1>
                <svg className="owner-sidebar-underline" viewBox="0 0 120 20" fill="none" aria-hidden="true">
                  <path className="owner-sidebar-underline-path" d="M3 10C31 3 88 3 117 10" pathLength="100" />
                  <path className="owner-sidebar-underline-path" d="M25 16C45 11 75 11 96 14" pathLength="100" />
                </svg>
              </div>
              <button type="button" className="mobile-sidebar-close owner-sidebar-close relative ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-full lg:hidden" onClick={() => setMoreOpen(false)} aria-label="Close navigation" title="Close"><Icon name="close" size={18} /></button>
            </div>
            <div className="relative flex min-h-0 flex-1 flex-col">
              <span
                className="owner-sidebar-indicator"
                aria-hidden="true"
                style={{
                  transform: `translateY(${sidebarIndicatorTop - 2}px)`,
                  height: `${sidebarIndicatorHeight + 2}px`,
                }}
              />
              <nav ref={sidebarNavRef} className="dashboard-sidebar-nav flex min-h-0 flex-1 flex-col justify-between space-y-1" aria-label="Owner sections">
                {tabs.map(([id, label, icon], index) => (
                  <button
                    type="button"
                    key={id}
                    onClick={() => {
                      if (id === 'support') {
                        openSupportPage()
                      } else {
                        setTab(id)
                        setMoreOpen(false)
                      }
                    }}
                    title={sidebarCollapsed || id === 'support' ? label : undefined}
                    aria-label={sidebarCollapsed ? label : undefined}
                    aria-current={(supportOpen ? id === 'support' : tab === id) ? 'page' : undefined}
                    aria-haspopup={id === 'support' && supportOpen ? 'dialog' : undefined}
                    aria-expanded={id === 'support' && supportOpen ? true : undefined}
                    style={{ '--item-index': index }}
                    className={`dashboard-sidebar-nav-item owner-sidebar-nav-button relative z-[1] flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold transition-colors ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''} ${(supportOpen ? id === 'support' : tab === id) ? 'bg-transparent text-cobalt' : 'bg-transparent text-slate-600 hover:bg-slate-50 hover:text-obsidian'}`}
                  >
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-current transition-all duration-300 ${(supportOpen ? id === 'support' : tab === id) ? 'owner-sidebar-icon-active bg-cobalt text-white' : ''}`}>
                      <Icon name={icon} size={18} />
                    </span>
                    <span className={sidebarCollapsed ? 'lg:hidden' : ''}>{label}</span>
                  </button>
                ))}
              </nav>
            </div>
            <div className="dashboard-sidebar-footer mt-auto pt-3">
              <DashboardSidebarBrand collapsed={sidebarCollapsed} />
            </div>
          </div>
        </aside>

      <section className={`owner-dashboard-content min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-24 transition-[margin] sm:px-6 sm:pb-24 ${tab === 'profile' ? 'lg:pb-2' : ''} ${sidebarCollapsed ? 'lg:ml-[76px]' : 'lg:ml-60'}`}>
          <header className="owner-dashboard-header sticky top-0 z-50 -mx-4 mb-4 flex min-h-14 items-center justify-between gap-3 px-4 py-3 sm:-mx-6 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-cobalt/10 text-cobalt">
                <Icon name="calculator" size={20} />
              </span>
              <h1 className="min-w-0 break-words font-heading text-base font-bold text-obsidian sm:text-lg">
                TallyGo <span className="font-medium text-slate-600">- Attendance &amp; Payroll</span>
              </h1>
            </div>
            <button type="button" className="btn-secondary owner-header-logout h-10 w-10 min-h-10 shrink-0 justify-center px-0 sm:w-auto sm:px-4" onClick={logout} aria-label="Logout" title="Logout">
              <Icon name="logout" size={18} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </header>
          {tab !== 'support' && (
            <OwnerBilling
              state={billingState}
              shopId={ownerShop.id}
              orgName={shop.shop_name}
              onRefresh={() => refreshBilling()}
              onOpenSubscription={() => setTab('subscription')}
            />
          )}
        <>
            {tab !== 'profile' && tab !== 'support' && (
              <div className="mb-5 flex flex-wrap items-end gap-4">
                <div className="min-h-[48px]">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Selected period</p>
                  <h2 className="mt-1 font-heading text-xl leading-7 font-bold text-obsidian">{monthLabel}</h2>
                </div>
                <MonthPicker
                  className="w-full sm:w-52 [&_.field-input]:mt-0"
                  label=""
                  value={selectedMonth}
                  max={currentMonth}
                  onChange={(value) => {
                    if (value && value <= currentMonth) {
                      setSelectedMonth(value)
                      setAttendanceDateFilter('')
                      setAttendancePage(1)
                      setPayrollPage(1)
                      setDashboardRecentPage(1)
                      setDashboardPopup(null)
                    }
                  }}
                />
              </div>
            )}

            {tab === 'dashboard' && (
              <div className="space-y-5">
                <div>
                  <p className="text-sm text-slate-600">A quick overview of your team and payroll.</p>
                  <h2 className="mt-1 font-heading text-[21px] font-bold text-obsidian sm:text-2xl">{shop.shop_name || 'Your workspace'}</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <MetricCard label="Total workers" value={workers.filter((worker) => worker.is_active).length} icon="users" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('workers') }} />
                  <MetricCard label="Present today" value={presentToday} icon="camera" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('present') }} />
                  <MetricCard label="Absent today" value={absentToday} icon="calendar" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('absent') }} />
                  <MetricCard label="Late arrivals" value={lateToday} icon="clock" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('late') }} />
                  <MetricCard label="Missed clock-outs today" value={autoClockOutsToday} icon="clock" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('missed') }} />
                  <MetricCard label="Advances this month" value={formatMoney(monthlyAdvances)} icon="wallet" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('advances') }} />
                  <MetricCard label="Salary paid this month" value={formatMoney(monthlyPayouts)} icon="wallet" onClick={() => { setDashboardPopupPage(1); setDashboardPopup('payouts') }} />
                </div>
                <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div><h3 className="font-heading text-lg font-bold text-obsidian">Recent attendance</h3><p className="mt-1 text-sm text-slate-500">Latest check-ins and check-outs this month</p></div>
                    <button type="button" className="text-sm font-bold text-cobalt" onClick={() => setTab('attendance')}>View all</button>
                  </div>
                  <div className="mt-4 divide-y divide-slate-100">
                    {paginateItems(attendance.filter((record) => record.att_date.slice(0, 7) === selectedMonth), dashboardRecentPage, listPageSize).length ? paginateItems(attendance.filter((record) => record.att_date.slice(0, 7) === selectedMonth), dashboardRecentPage, listPageSize).map((record) => {
                      const worker = workers.find((item) => item.id === record.worker_id)
                      return <div key={record.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                        <div className="min-w-0"><p className="break-words font-semibold text-obsidian">{worker?.name || 'Worker'}</p><p className="break-words text-xs text-slate-500">{record.att_date} · In {formatAttendanceTime(record.check_in_time, record.att_date)}{record.check_out_time ? ` · Out ${formatAttendanceTime(record.check_out_time, record.att_date)}` : ''}</p></div>
                        <span className="flex flex-col items-end gap-1"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold capitalize text-emerald-700">{record.status}</span>{record.auto_clock_out && <AutoClockOutBadge />}</span>
                      </div>
                    }) : <p className="py-4 text-sm text-slate-500">No attendance for this month yet.</p>}
                  </div>
                  {attendance.filter((record) => record.att_date.slice(0, 7) === selectedMonth).length > 0 && (
                    <div className="mt-3">
                      <ListPagination
                        page={dashboardRecentPage}
                        pageSize={listPageSize}
                        total={attendance.filter((record) => record.att_date.slice(0, 7) === selectedMonth).length}
                        onPageChange={setDashboardRecentPage}
                        label="attendance entries"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'shop' && (
              <>
              <form className="grid min-w-0 grid-cols-1 gap-5 rounded-card border border-slate-200 bg-white p-5 shadow-card lg:grid-cols-2" onSubmit={saveShop}>
                <label className="field-label">Shop / Showroom / Factory Name
                  <input className="field-input" value={shop.shop_name || ''} onChange={(event) => setShop({ ...shop, shop_name: event.target.value })} required />
                </label>
                <label className="field-label">Business Category
                  <SelectField className="field-input" value={shop.business_type || 'shop'} onChange={(event) => setShop({ ...shop, business_type: event.target.value })}>
                    <option value="shop">Shop</option><option value="showroom">Showroom</option><option value="factory">Factory</option>
                  </SelectField>
                </label>
                <TimePicker label="Shift Start" value={String(shop.shift_start || '').slice(0, 5)} onChange={(value) => setShop({ ...shop, shift_start: value })} required />
                <TimePicker label="Shift End" value={String(shop.shift_end || '').slice(0, 5)} onChange={(value) => setShop({ ...shop, shift_end: value })} required />
                <label className="field-label">Shift Hours
                  <input className="field-input" type="number" min="1" max="24" step="0.25" value={shop.shift_hours ?? 8} onChange={(event) => setShop({ ...shop, shift_hours: event.target.value })} required />
                </label>
                {shiftHoursNeedReview && (
                  <p className="rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2" role="status">
                    Shift times span {new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(scheduledShiftHours)} hours, while payroll uses {payrollShiftHours} shift hours. Automatic clock-out follows the shift end plus grace; verify these settings before saving.
                  </p>
                )}
                <label className="field-label">Late-coming allowance (minutes)
                  <input className="field-input" type="number" min="0" max="240" value={shop.late_allowance_minutes ?? 30} onChange={(event) => setShop({ ...shop, late_allowance_minutes: event.target.value })} required />
                </label>
                <label className="field-label">Overtime grace (minutes)
                  <input className="field-input" type="number" min="0" max="240" value={shop.overtime_grace_minutes ?? 30} onChange={(event) => setShop({ ...shop, overtime_grace_minutes: event.target.value })} required />
                </label>
                <p className="rounded-control bg-blue-50 p-4 text-sm text-blue-800 lg:col-span-2">
                  Overtime starts when a worker stays longer than {Number(shop.overtime_grace_minutes ?? 30)} minutes after shift-end. Once triggered, all extra time—including the grace period—is paid per minute.
                </p>
                <label className="field-label">Location Mode
                  <SelectField className="field-input" value={shop.location_mode || 'fixed'} onChange={(event) => setShop({ ...shop, location_mode: event.target.value })}>
                    <option value="fixed">Fixed Location (50m Geofence)</option>
                    <option value="random">Random Location (Anywhere)</option>
                  </SelectField>
                </label>
                <label className="field-label">Salary Calculation Basis
                  <SelectField className="field-input" value={shop.salary_basis || 'fixed30'} onChange={(event) => setShop({ ...shop, salary_basis: event.target.value })}>
                    <option value="fixed30">Fixed 30 Days</option>
                    <option value="actual">Actual Month Days</option>
                  </SelectField>
                </label>
                <div className="lg:col-span-2 rounded-control border border-slate-200 p-4">
                  <p className="text-sm font-bold text-obsidian">Shop GPS location</p>
                  <p className="mt-1 text-sm text-slate-600">Use a mobile phone while standing inside the shop. Accuracy below 30 m is recommended.</p>
                  <button type="button" className="btn-secondary mt-4 max-w-full flex-wrap whitespace-normal px-3 text-center sm:px-5" onClick={setCurrentLocation}><Icon name="location" /> Set Current Shop Location</button>
                  {gpsMessage && <p className="mt-3 text-sm font-medium text-cobalt">{gpsMessage}</p>}
                  {gpsAccuracy !== null && <p className="mt-1 text-xs text-slate-500">GPS accuracy: {gpsAccuracy} m</p>}
                  {shop.shop_lat && shop.shop_lng && <p className="mt-2 text-xs tabular-nums text-slate-500">{Number(shop.shop_lat).toFixed(6)}, {Number(shop.shop_lng).toFixed(6)}</p>}
                </div>
                <div className="lg:col-span-2">
                  <button type="submit" className="btn-primary min-h-10 px-5 py-2">Save Shop Settings</button>
                </div>
              </form>
              <SupportHubTrigger className="mt-4" onClick={openSupportPage} opensDialog={false} />
              </>
            )}

            {tab === 'workers' && (
              <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
                <form className="h-fit rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveWorker}>
                  <h2 className="font-heading text-lg font-bold text-obsidian">{workerForm.id ? 'Edit Worker' : 'Add Worker'}</h2>
                  <label className="field-label mt-4">Name<input className="field-input" value={workerForm.name} onChange={(event) => setWorkerForm({ ...workerForm, name: event.target.value })} required /></label>
                  <label className="field-label mt-4">Mobile<input className="field-input" inputMode="tel" maxLength={10} value={workerForm.mobile} onChange={(event) => setWorkerForm({ ...workerForm, mobile: event.target.value.replace(/\D/g, '').slice(0, 10) })} required /></label>
                  <label className="field-label mt-4">{workerForm.id ? 'New 4-Digit PIN' : '4-Digit PIN'}<input className="field-input" type="password" inputMode="numeric" maxLength={4} value={workerForm.pin} onChange={(event) => setWorkerForm({ ...workerForm, pin: event.target.value.replace(/\D/g, '').slice(0, 4) })} required /></label>
                  <label className="field-label mt-4">Monthly Fixed Salary<input className="field-input" type="number" min="0" value={workerForm.monthlySalary} onChange={(event) => setWorkerForm({ ...workerForm, monthlySalary: event.target.value })} required /></label>
                  <label className="field-label mt-4">Piece Rate (optional)<input className="field-input" type="number" min="0" step="0.01" value={workerForm.pieceRate} onChange={(event) => setWorkerForm({ ...workerForm, pieceRate: event.target.value })} /></label>
                  <label className="mt-4 flex items-center gap-3 text-sm font-medium text-slate-700"><input type="checkbox" checked={workerForm.isActive} onChange={(event) => setWorkerForm({ ...workerForm, isActive: event.target.checked })} /> Active worker</label>
                  <p className="mt-4 rounded-control bg-slate-50 p-3 text-sm text-slate-600">Rate preview: <strong className="text-obsidian">{formatMoney(perDayPreview)} / day</strong> · {formatMoney(perHourPreview)} / hour · {formatMoney(perMinutePreview)} / minute</p>
                  <button type="submit" className="btn-primary mt-4 w-full">Save Worker</button>
                </form>
                <div className="space-y-4">
                  <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-obsidian">{filteredWorkers.length} worker{filteredWorkers.length === 1 ? '' : 's'}</h3>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="field-label">Search workers
                        <input className="field-input" type="search" placeholder="Name or mobile number" value={workerSearch} onChange={(event) => { setWorkerSearch(event.target.value); setWorkerPage(1) }} />
                      </label>
                      <AmountRangeFilter
                        minimum={workerAmountMin}
                        maximum={workerAmountMax}
                        onMinimumChange={(value) => { setWorkerAmountMin(value); setWorkerPage(1) }}
                        onMaximumChange={(value) => { setWorkerAmountMax(value); setWorkerPage(1) }}
                      />
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-card">
                  <div className="space-y-3 p-3 lg:hidden">
                    {pagedWorkers.map((worker) => (
                      <article key={worker.id} className="rounded-control border border-slate-200 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h4 className="break-words font-bold text-obsidian">{worker.name}</h4>
                            <p className="mt-1 break-all text-sm text-slate-500">{worker.mobile}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2 py-1 text-xs ${worker.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{worker.is_active ? 'Active' : 'Inactive'}</span>
                        </div>
                        <p className="mt-3 text-sm text-slate-600">Monthly salary <strong className="text-obsidian">{formatMoney(worker.monthly_salary)}</strong></p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" className="btn-secondary min-h-9 px-3 text-xs" onClick={() => setSelectedWorker(worker)}>View</button>
                          <button type="button" className="btn-secondary min-h-9 px-3 text-xs" onClick={() => editWorker(worker)}>Edit</button>
                          {worker.is_active && <button type="button" className="destructive-action min-h-9 px-3 text-xs" onClick={() => deactivateWorker(worker)}>Remove</button>}
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Worker</th><th className="p-4">Mobile</th><th className="p-4">Salary</th><th className="p-4">Status</th><th className="p-4">Actions</th></tr></thead>
                      <tbody>{pagedWorkers.map((worker) => (
                        <tr className="border-t border-slate-100" key={worker.id}>
                          <td className="p-4 font-semibold">{worker.name}</td><td className="p-4 tabular-nums">{worker.mobile}</td><td className="p-4 tabular-nums">{formatMoney(worker.monthly_salary)}</td>
                          <td className="p-4"><span className={`rounded-full px-2 py-1 text-xs ${worker.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{worker.is_active ? 'Active' : 'Inactive'}</span></td>
                          <td className="p-4"><div className="flex flex-wrap items-center gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-cobalt hover:bg-cobalt/10" onClick={() => setSelectedWorker(worker)} aria-label={`View ${worker.name}`} title="View"><Icon name="eye" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-slate-600 hover:bg-slate-100" onClick={() => editWorker(worker)} aria-label={`Edit ${worker.name}`} title="Edit"><Icon name="edit" size={17} /></button>{worker.is_active && <button type="button" className="grid h-8 w-8 place-items-center rounded-control text-red-600 hover:bg-red-50" onClick={() => deactivateWorker(worker)} aria-label={`Remove ${worker.name}`} title="Remove"><Icon name="trash" size={17} /></button>}</div></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  {!filteredWorkers.length && <p className="p-5 text-sm text-slate-500">No workers match these filters.</p>}
                  <div className="px-4"><ListPagination page={workerPage} pageSize={listPageSize} total={filteredWorkers.length} onPageChange={setWorkerPage} label="workers" /></div>
                </div>
                {workerDetail && selectedWorker && (
                  <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Worker profile</p><h3 className="mt-1 font-heading text-xl font-bold text-obsidian">{selectedWorker.name}</h3><p className="mt-1 text-sm text-slate-500">Added {new Date(selectedWorker.created_at).toLocaleString('en-IN')} · {selectedWorker.mobile}</p>{selectedWorker.updated_at && <p className="mt-1 text-xs text-slate-400">Last updated {new Date(selectedWorker.updated_at).toLocaleString('en-IN')}</p>}</div>
                      <div className="flex flex-wrap gap-1"><button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-cobalt hover:bg-cobalt/10" disabled={slipBusyWorker === selectedWorker.id} onClick={() => downloadSalarySlip(workerDetail)} aria-label="Download PDF slip" title="Download PDF"><Icon name="pdf" size={18} /></button><button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-cobalt hover:bg-cobalt/10" disabled={slipBusyWorker === selectedWorker.id} onClick={() => shareSalarySlip(workerDetail)} aria-label="Share PDF" title="Share PDF"><Icon name="share" size={18} /></button><button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-emerald-700 hover:bg-emerald-50" onClick={() => openWorkerWhatsApp(workerDetail)} aria-label="Open WhatsApp" title="WhatsApp"><Icon name="whatsapp" size={21} /></button><button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-slate-600 hover:bg-slate-100" onClick={() => editWorker(selectedWorker)} aria-label="Edit worker" title="Edit"><Icon name="edit" size={18} /></button>{selectedWorker.is_active && <button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-red-200 text-red-600 hover:bg-red-50" onClick={() => deactivateWorker(selectedWorker)} aria-label="Remove worker" title="Remove"><Icon name="trash" size={18} /></button>}<button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-slate-500 hover:bg-slate-100" onClick={() => setSelectedWorker(null)} aria-label="Close worker details" title="Close"><Icon name="close" size={18} /></button></div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                      <MetricCard label="Monthly salary" value={formatMoney(selectedWorker.monthly_salary)} />
                      <MetricCard label="Per day" value={formatMoney(workerDetail.perDay)} />
                      <MetricCard label="Overtime / minute" value={formatMoney(workerDetail.perMinute)} />
                      <MetricCard label="Piece rate" value={formatMoney(selectedWorker.piece_rate)} />
                      <MetricCard label="Present days" value={workerDetail.presentDays} />
                      <MetricCard label="Paid holidays" value={workerDetail.paidHolidays} />
                      <MetricCard label="Earned for attendance" value={formatMoney(workerDetail.presentEarnings)} />
                      <MetricCard label="Worked duration" value={formatDuration(workerDetail.workedMinutes)} />
                      <MetricCard label="Early-leave duration" value={formatDuration(workerDetail.earlyLeaveMinutes)} />
                      <MetricCard label="Missed clock-outs" value={workerDetail.autoClockOutCount} />
                      <MetricCard label="Late duration" value={formatDuration(workerDetail.lateMinutes)} />
                      <MetricCard label="Overtime" value={`${formatDuration(workerDetail.overtimeMinutes)} · ${formatMoney(workerDetail.overtime)}`} />
                      <MetricCard label="Advances this month" value={formatMoney(workerDetail.totalAdvances)} />
                      <MetricCard label="Net pending" value={formatMoney(workerDetail.net)} />
                    </div>
                    <details className="mt-4 rounded-control border border-slate-200 p-4">
                      <summary className="cursor-pointer text-sm font-bold text-obsidian">Full ledger details</summary>
                      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
                        <MetricCard label="Half days" value={workerDetail.halfDays} />
                        <MetricCard label="Early-going impact" value={formatMoney(workerDetail.earlyGoingImpact)} />
                        <MetricCard label="Advances all time" value={formatMoney(workerDetail.cumulativeAdvances)} />
                        <MetricCard label="Carry-forward" value={formatMoney(workerDetail.carryForward)} />
                        <MetricCard label="Salary paid this month" value={formatMoney(workerDetail.salaryPaid)} />
                        <MetricCard label="Salary paid all time" value={formatMoney(workerDetail.totalSalaryPaid)} />
                      </div>
                    </details>
                    <div className="mt-5">
                      <div className="mb-2 flex items-center justify-between"><h4 className="font-bold text-obsidian">{monthLabel} calendar</h4><span className="text-xs text-slate-500">P present · L late · O overtime · H holiday · A absent</span></div>
                      <div className="grid grid-cols-7 gap-1 text-center text-xs">
                        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span className="py-2 font-bold text-slate-400" key={`${day}-${index}`}>{day}</span>)}
                        {Array.from({ length: new Date(Date.UTC(year, month - 1, 1)).getUTCDay() }, (_, index) => <span key={`blank-${index}`} />)}
                        {calendarDays.map((date) => {
                          const record = attendance.find((item) => item.worker_id === selectedWorker.id && item.att_date === date)
                          const holiday = holidays.find((item) => item.holiday_date === date && item.is_paid_holiday)
                          const late = record && calculateLateMinutes(record.check_in_time, date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30)) > 0
                          const overtime = Number(record?.overtime_minutes || 0) > 0
                          const code = record?.auto_clock_out
                            ? 'M'
                            : record?.status === 'present'
                            ? `${late ? 'L' : 'P'}${overtime ? 'O' : ''}`
                            : record?.status === 'holiday' || (!record && holiday)
                              ? 'H'
                              : record || date <= today ? 'A' : ''
                          const tone = code.includes('P') || code.includes('L') ? 'bg-emerald-50 text-emerald-700' : code === 'H' ? 'bg-blue-50 text-blue-700' : code === 'A' ? 'bg-red-50 text-red-600' : code === 'M' ? 'bg-amber-100 text-amber-900' : 'text-slate-300'
                          return <span key={date} title={`${date}${code ? ` · ${code === 'M' ? 'Auto clock-out missed' : code}` : ''}`} className={`grid aspect-square place-items-center rounded-control ${tone}`}>{date.slice(-2)}<small className="font-bold">{code}</small></span>
                        })}
                      </div>
                    </div>
                  </div>
                )}
                </div>
              </div>
            )}

            {tab === 'attendance' && (
              <div className="space-y-5">
                <div className="grid gap-3 rounded-card border border-slate-200 bg-white p-4 shadow-card sm:grid-cols-2 xl:grid-cols-4">
                  <DatePicker
                    className="w-full max-w-xs"
                    label="Filter by date"
                    value={attendanceDateFilter}
                    max={today}
                    onChange={(value) => {
                      if (value > today) return
                      setAttendanceDateFilter(value)
                      if (value) setSelectedMonth(value.slice(0, 7))
                      setAttendancePage(1)
                    }}
                  />
                  <label className="field-label block w-full max-w-xs">Clock-out type
                    <SelectField className="field-input" value={attendanceTypeFilter} onChange={(event) => { setAttendanceTypeFilter(event.target.value); setAttendancePage(1) }}>
                      <option value="all">All attendance</option>
                      <option value="auto">Auto Clock-Out • Missed</option>
                    </SelectField>
                  </label>
                  <label className="field-label">Search
                    <input className="field-input" type="search" value={attendanceSearch} onChange={(event) => { setAttendanceSearch(event.target.value); setAttendancePage(1) }} placeholder="Worker, status, date, time…" />
                  </label>
                  <AmountRangeFilter
                    minimum={attendanceAmountMin}
                    maximum={attendanceAmountMax}
                    onMinimumChange={(value) => { setAttendanceAmountMin(value); setAttendancePage(1) }}
                    onMaximumChange={(value) => { setAttendanceAmountMax(value); setAttendancePage(1) }}
                  />
                  <div className="flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-4">
                    <button type="button" className="btn-secondary min-h-10" onClick={() => { setSelectedMonth(currentMonth); setAttendanceDateFilter(today); setAttendancePage(1) }}>Today</button>
                    <button type="button" className="btn-secondary min-h-10" onClick={() => { setAttendanceDateFilter(''); setAttendancePage(1) }}>All dates this month</button>
                    <span className="self-center text-xs text-slate-500">{attendanceRows.length} matching records</span>
                  </div>
                </div>
                <form className="rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveAttendance}>
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-heading text-lg font-bold text-obsidian">{attendanceForm.id ? 'Edit attendance' : 'Manual attendance'}</h2><p className="mt-1 text-sm text-slate-500">Add or correct a worker record. Clock times are optional for absent/holiday records.</p></div>{attendanceForm.id && <button type="button" className="grid h-9 w-9 place-items-center rounded-control text-slate-500 hover:bg-slate-100" onClick={() => setAttendanceForm({ id: null, workerId: '', date: getIndiaDate(), checkIn: '', checkOut: '', status: 'present', pieces: '0', overtimeMinutes: '0', autoClockOut: false })} aria-label="Cancel edit" title="Cancel edit"><Icon name="close" size={18} /></button>}</div>
                  <div className="attendance-form-fields mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="field-label">Worker<SelectField className="field-input" value={attendanceForm.workerId} onChange={(event) => setAttendanceForm({ ...attendanceForm, workerId: event.target.value })} required><option value="">Select worker</option>{workers.map((worker) => <option value={worker.id} key={worker.id}>{worker.name}</option>)}</SelectField></label>
                    <DatePicker label="Date" value={attendanceForm.date} max={today} onChange={(value) => setAttendanceForm({ ...attendanceForm, date: value })} required />
                    <label className="field-label">Status<SelectField className="field-input" value={attendanceForm.status} onChange={(event) => setAttendanceForm({ ...attendanceForm, status: event.target.value })}><option value="present">Present</option><option value="absent">Absent</option><option value="holiday">Holiday</option></SelectField></label>
                    <label className="field-label">Pieces<input className="field-input" type="number" min="0" step="1" value={attendanceForm.pieces} onChange={(event) => setAttendanceForm({ ...attendanceForm, pieces: event.target.value })} /></label>
                    <DateTimePicker label="Clock in" value={attendanceForm.checkIn} baseDate={attendanceForm.date} onChange={(value) => setAttendanceForm({ ...attendanceForm, checkIn: value })} />
                    <DateTimePicker label="Clock out" value={attendanceForm.checkOut} baseDate={attendanceForm.date} onChange={(value) => setAttendanceForm({ ...attendanceForm, checkOut: value })} />
                    {!attendanceForm.checkOut && <label className="field-label">Manual overtime minutes<input className="field-input" type="number" min="0" step="1" value={attendanceForm.overtimeMinutes} onChange={(event) => setAttendanceForm({ ...attendanceForm, overtimeMinutes: event.target.value })} /></label>}
                    <div className="flex items-end"><button type="submit" className="btn-primary w-full">{attendanceForm.id ? 'Update entry' : 'Add entry'}</button></div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">Photo clock-ins/outs are securely stored for worker-captured records. Manual records are clearly identified by missing photos.</p>
                </form>

                <div className="space-y-3 lg:hidden">
                  {pagedAttendance.map((item) => {
                    const worker = workers.find((entry) => entry.id === item.worker_id)
                    const lateMinutes = calculateLateMinutes(item.check_in_time, item.att_date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30))
                    const dailyNet = getAttendanceNet(item, worker)
                    return <article className="rounded-card border border-slate-200 bg-white p-4 shadow-card" key={item.id}>
                      <div className="flex gap-3">
                        <div className="flex shrink-0 gap-1">
                          {item.selfie_path && selfieUrls[item.selfie_path] ? <img src={selfieUrls[item.selfie_path]} alt={`${worker?.name || 'Worker'} clock-in`} title="Clock-in photo" className="h-14 w-14 rounded-control object-cover" /> : <span className="grid h-14 w-14 place-items-center rounded-control bg-slate-100 text-xs text-slate-500">No photo</span>}
                          {item.selfie_out_path && selfieUrls[item.selfie_out_path] && <img src={selfieUrls[item.selfie_out_path]} alt={`${worker?.name || 'Worker'} clock-out`} title="Clock-out photo" className="h-14 w-14 rounded-control object-cover" />}
                        </div>
                        <div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><p className="truncate font-bold text-obsidian">{worker?.name || 'Worker'}</p><span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold capitalize text-emerald-700">{item.status}</span></div><p className="mt-1 text-xs text-slate-500">{item.att_date} · In {formatAttendanceTime(item.check_in_time, item.att_date)} · Out {formatAttendanceTime(item.check_out_time, item.att_date)}</p>{item.auto_clock_out && <AutoClockOutBadge />}<p className="mt-1 text-xs text-slate-600">Worked {formatDuration(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))} · Late {formatDuration(lateMinutes)} · OT {formatDuration(item.auto_clock_out ? 0 : item.overtime_minutes)} ({formatMoney(item.auto_clock_out ? 0 : item.overtime_amt)})</p>{item.early_leave_minutes > 0 && <p className="mt-1 text-xs text-amber-700">Early leave {formatDuration(item.early_leave_minutes)} · Earned {formatMoney(item.earned_amount)}</p>}<p className="mt-1 text-xs font-bold text-obsidian">Net amount {formatMoney(dailyNet)} · Pieces {item.pieces_done || 0}</p></div>
                      </div>
                      <div className="mt-3 flex justify-end gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-slate-600 hover:bg-slate-100" onClick={() => editAttendance(item)} aria-label="Edit attendance" title="Edit"><Icon name="edit" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-red-600 hover:bg-red-50" onClick={() => deleteAttendance(item)} aria-label="Delete attendance" title="Delete"><Icon name="trash" size={17} /></button></div>
                    </article>
                  })}
                  {!attendanceRows.length && <p className="rounded-card border border-slate-200 bg-white p-6 text-sm text-slate-500">No attendance matches these filters.</p>}
                </div>

                <div className="hidden overflow-hidden rounded-card border border-slate-200 bg-white shadow-card lg:block">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Photo</th><th className="p-4">Date / Worker</th><th className="p-4">In / Out</th><th className="p-4">Status</th><th className="p-4">Late</th><th className="p-4">Overtime</th><th className="p-4">Actions</th></tr></thead>
                      <tbody>{pagedAttendance.map((item) => {
                        const worker = workers.find((entry) => entry.id === item.worker_id)
                        const lateMinutes = calculateLateMinutes(item.check_in_time, item.att_date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30))
                        const dailyNet = getAttendanceNet(item, worker)
                        return <tr className="border-t border-slate-100" key={item.id}>
                          <td className="p-3"><div className="flex gap-1">{item.selfie_path && selfieUrls[item.selfie_path] && <img src={selfieUrls[item.selfie_path]} alt={`${worker?.name || 'Worker'} clock-in`} title="Clock-in photo" className="h-10 w-10 rounded-control object-cover" />}{item.selfie_out_path && selfieUrls[item.selfie_out_path] && <img src={selfieUrls[item.selfie_out_path]} alt={`${worker?.name || 'Worker'} clock-out`} title="Clock-out photo" className="h-10 w-10 rounded-control object-cover" />}{!item.selfie_path && <span className="text-xs text-slate-400">—</span>}</div></td>
                          <td className="p-4"><p className="font-semibold">{worker?.name || 'Worker'}</p><p className="text-xs text-slate-500">{item.att_date}</p></td>
                          <td className="p-4 tabular-nums">{formatAttendanceTime(item.check_in_time, item.att_date)} / {formatAttendanceTime(item.check_out_time, item.att_date)}</td>
                          <td className="p-4 capitalize">{item.status}{item.auto_clock_out && <AutoClockOutBadge />}<p className="text-xs text-slate-500">{formatMoney(dailyNet)} net</p><p className="text-xs text-slate-500">Worked {formatDuration(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))}</p>{item.early_leave_minutes > 0 && <p className="text-xs text-amber-700">Early {formatDuration(item.early_leave_minutes)} · {formatMoney(item.earned_amount)}</p>}</td><td className="p-4">{formatDuration(lateMinutes)}</td><td className="p-4">{formatDuration(item.auto_clock_out ? 0 : item.overtime_minutes)} · {formatMoney(item.auto_clock_out ? 0 : item.overtime_amt)}</td>
                          <td className="p-4"><div className="flex gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-slate-600 hover:bg-slate-100" onClick={() => editAttendance(item)} aria-label="Edit attendance" title="Edit"><Icon name="edit" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-red-600 hover:bg-red-50" onClick={() => deleteAttendance(item)} aria-label="Delete attendance" title="Delete"><Icon name="trash" size={17} /></button></div></td>
                        </tr>
                      })}</tbody>
                    </table>
                  </div>
                  {!attendanceRows.length && <p className="p-5 text-sm text-slate-500">No attendance matches these filters.</p>}
                </div>
                <ListPagination page={attendancePage} pageSize={listPageSize} total={attendanceRows.length} onPageChange={setAttendancePage} label="attendance records" />
              </div>
            )}

            {tab === 'advances' && (
              <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
                <form className="h-fit rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveAdvance}>
                  <h2 className="font-heading text-lg font-bold text-obsidian">Record Advance</h2>
                  <label className="field-label mt-4">Worker<SelectField className="field-input" value={advanceForm.workerId} onChange={(event) => setAdvanceForm({ ...advanceForm, workerId: event.target.value })} required><option value="">Select worker</option>{workers.map((worker) => <option value={worker.id} key={worker.id}>{worker.name}</option>)}</SelectField></label>
                  <DatePicker className="mt-4" label="Date" value={advanceForm.date} max={today} onChange={(value) => setAdvanceForm({ ...advanceForm, date: value })} required />
                  <label className="field-label mt-4">Amount<input className="field-input" type="number" min="0" step="0.01" value={advanceForm.amount} onChange={(event) => setAdvanceForm({ ...advanceForm, amount: event.target.value })} required /></label>
                  <label className="field-label mt-4">Note<input className="field-input" value={advanceForm.note} onChange={(event) => setAdvanceForm({ ...advanceForm, note: event.target.value })} /></label>
                  <button type="submit" className="btn-primary mt-4 w-full">Save Advance</button>
                </form>
                <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="field-label">Search advances
                      <input className="field-input" type="search" value={advanceSearch} onChange={(event) => { setAdvanceSearch(event.target.value); setAdvancePage(1) }} placeholder="Worker, date, note or amount" />
                    </label>
                    <label className="field-label">Date
                      <DatePicker label="" value={advanceDateFilter} max={today} onChange={(value) => { setAdvanceDateFilter(value); setAdvancePage(1) }} />
                    </label>
                    <AmountRangeFilter
                      minimum={advanceAmountMin}
                      maximum={advanceAmountMax}
                      onMinimumChange={(value) => { setAdvanceAmountMin(value); setAdvancePage(1) }}
                      onMaximumChange={(value) => { setAdvanceAmountMax(value); setAdvancePage(1) }}
                    />
                    <div className="flex flex-wrap items-end gap-2">
                      <button type="button" className="btn-secondary min-h-10" onClick={() => { setAdvanceDateFilter(today); setAdvancePage(1) }}>Today</button>
                      <button type="button" className="btn-secondary min-h-10" onClick={() => { setAdvanceDateFilter(''); setAdvancePage(1) }}>All dates</button>
                      <span className="self-center text-xs text-slate-500">{filteredAdvances.length} matching</span>
                    </div>
                  </div>
                  <div className="mt-4 overflow-hidden rounded-control border border-slate-100">
                  {pagedAdvances.map((advance) => {
                    const worker = workers.find((entry) => entry.id === advance.worker_id)
                    return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 text-sm" key={advance.id}><div className="min-w-0"><p className="font-semibold text-obsidian">{worker?.name || 'Worker'}</p><p className="break-words text-slate-500">{advance.adv_date} · {advance.note || 'Advance'}</p></div>                    <div className="flex items-center gap-2 text-right"><p className="font-bold">{formatMoney(advance.amount)}</p>{worker?.mobile && <a className="grid h-8 w-8 place-items-center rounded-control text-emerald-700 hover:bg-emerald-50" target="_blank" rel="noreferrer" href={`https://wa.me/91${worker.mobile}?text=${encodeURIComponent(`Advance: ${formatMoney(advance.amount)} on ${advance.adv_date}`)}`} aria-label={`WhatsApp ${worker.name}`} title="WhatsApp"><Icon name="whatsapp" size={20} /></a>}</div></div>
                  })}
                  {!filteredAdvances.length && <p className="p-5 text-sm text-slate-500">No advances match these filters.</p>}
                  </div>
                  <ListPagination page={advancePage} pageSize={listPageSize} total={filteredAdvances.length} onPageChange={setAdvancePage} label="advances" />
                </div>
              </div>
            )}

            {tab === 'payouts' && (
              <div className="space-y-5">
                <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
                  <form className="h-fit rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveSalaryPayout}>
                    <h2 className="font-heading text-lg font-bold text-obsidian">{payoutForm.id ? 'Edit salary payout' : 'Record salary payout'}</h2>
                    <p className="mt-1 text-sm text-slate-500">Keep salary payments separate from short-term advances.</p>
                    <label className="field-label mt-4">Worker
                      <SelectField className="field-input" value={payoutForm.workerId} onChange={(event) => setPayoutForm({ ...payoutForm, workerId: event.target.value })} required disabled={Boolean(payoutForm.id)}>
                        <option value="">Select worker</option>{workers.map((worker) => <option value={worker.id} key={worker.id}>{worker.name}</option>)}
                      </SelectField>
                    </label>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <MonthPicker label="Period from" value={payoutForm.periodStart} max={currentMonth} onChange={(value) => setPayoutForm({ ...payoutForm, periodStart: value, periodEnd: payoutForm.periodEnd < value ? value : payoutForm.periodEnd })} />
                      <MonthPicker label="Period to" value={payoutForm.periodEnd} min={payoutForm.periodStart} max={currentMonth} onChange={(value) => setPayoutForm({ ...payoutForm, periodEnd: value })} />
                    </div>
                    <DatePicker className="mt-4" label="Payout date" value={payoutForm.payoutDate} max={today} onChange={(value) => setPayoutForm({ ...payoutForm, payoutDate: value })} required />
                    <label className="field-label mt-4">Amount paid<input className="field-input" type="number" min="0.01" step="0.01" value={payoutForm.amount} onChange={(event) => setPayoutForm({ ...payoutForm, amount: event.target.value })} required /></label>
                    <label className="field-label mt-4">Payment mode
                      <SelectField className="field-input" value={payoutForm.paymentMode} onChange={(event) => setPayoutForm({ ...payoutForm, paymentMode: event.target.value })}>
                        <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="other">Other</option>
                      </SelectField>
                    </label>
                    <label className="field-label mt-4">Note (optional)<input className="field-input" maxLength={500} value={payoutForm.note} onChange={(event) => setPayoutForm({ ...payoutForm, note: event.target.value })} placeholder="Festival settlement, month-end…" /></label>
                    <p className="mt-3 rounded-control bg-blue-50 p-3 text-xs leading-5 text-blue-800">Covered months are for reference. The balance is reduced on the actual payout date, so multi-month payouts are counted once and unpaid balances carry forward.</p>
                    <button type="submit" className="btn-primary mt-4 w-full">{payoutForm.id ? 'Update payout' : 'Save salary payout'}</button>
                    {payoutForm.id && <button type="button" className="mt-3 min-h-10 w-full text-sm font-semibold text-slate-500" onClick={resetPayoutForm}>Cancel edit</button>}
                  </form>

                  <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h2 className="font-heading text-lg font-bold text-obsidian">Salary payout history</h2><p className="mt-1 text-sm text-slate-500">{filteredPayouts.length} payout{filteredPayouts.length === 1 ? '' : 's'} · separate from advances</p></div>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <label className="field-label sm:col-span-2 xl:col-span-1">Search
                        <input className="field-input" type="search" value={payoutSearch} onChange={(event) => { setPayoutSearch(event.target.value); setPayoutPage(1) }} placeholder="Worker, mobile, note…" />
                      </label>
                      <label className="field-label">Worker
                        <SelectField className="field-input" value={payoutWorkerFilter} onChange={(event) => { setPayoutWorkerFilter(event.target.value); setPayoutPage(1) }}>
                          <option value="all">All workers</option>{workers.map((worker) => <option value={worker.id} key={worker.id}>{worker.name}</option>)}
                        </SelectField>
                      </label>
                      <label className="field-label">Month / year
                        <MonthPicker label="" value={payoutMonthFilter} max={currentMonth} onChange={(value) => { setPayoutMonthFilter(value); setPayoutPage(1) }} />
                      </label>
                      <label className="field-label">Payment mode
                        <SelectField className="field-input" value={payoutModeFilter} onChange={(event) => { setPayoutModeFilter(event.target.value); setPayoutPage(1) }}>
                          <option value="all">All modes</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="other">Other</option>
                        </SelectField>
                      </label>
                      <label className="field-label">Payout date
                        <DatePicker label="" value={payoutDateFilter} max={today} onChange={(value) => { setPayoutDateFilter(value); setPayoutPage(1) }} />
                      </label>
                      <AmountRangeFilter
                        minimum={payoutAmountMin}
                        maximum={payoutAmountMax}
                        onMinimumChange={(value) => { setPayoutAmountMin(value); setPayoutPage(1) }}
                        onMaximumChange={(value) => { setPayoutAmountMax(value); setPayoutPage(1) }}
                        className="sm:col-span-2"
                      />
                      <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
                        <button type="button" className="btn-secondary min-h-10" onClick={() => { setPayoutMonthFilter(currentMonth); setPayoutDateFilter(today); setPayoutPage(1) }}>Today</button>
                        <button type="button" className="btn-secondary min-h-10" onClick={() => { setPayoutMonthFilter(''); setPayoutDateFilter(''); setPayoutPage(1) }}>All dates</button>
                      </div>
                    </div>
                    <div className="mt-4 space-y-3 lg:hidden">
                      {pagedPayouts.map((payout) => {
                        const worker = workers.find((item) => item.id === payout.worker_id)
                        const period = payout.period_start === payout.period_end
                          ? payout.period_start.slice(0, 7)
                          : `${payout.period_start.slice(0, 7)} – ${payout.period_end.slice(0, 7)}`
                        return <article className="rounded-control border border-slate-200 p-4" key={payout.id}>
                          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-bold text-obsidian">{worker?.name || 'Worker'}</p><p className="mt-1 text-xs text-slate-500">{payout.payout_date} · Covers {period}</p></div><p className="shrink-0 font-bold text-obsidian">{formatMoney(payout.amount)}</p></div>
                          <p className="mt-2 text-xs text-slate-600">{payout.payment_mode.toUpperCase()} · {payout.note || 'No note'}</p>
                          <div className="mt-3 flex justify-end gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-slate-600 hover:bg-slate-100" onClick={() => editSalaryPayout(payout)} aria-label="Edit salary payout" title="Edit"><Icon name="edit" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-red-600 hover:bg-red-50" onClick={() => deleteSalaryPayout(payout)} aria-label="Delete salary payout" title="Delete"><Icon name="trash" size={17} /></button></div>
                        </article>
                      })}
                      {!filteredPayouts.length && <p className="rounded-control bg-slate-50 p-5 text-sm text-slate-500">No salary payouts match these filters.</p>}
                    </div>
                    <div className="mt-4 hidden overflow-x-auto lg:block">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Worker</th><th className="p-3">Payout date</th><th className="p-3">Period covered</th><th className="p-3">Amount</th><th className="p-3">Mode / note</th><th className="p-3">Actions</th></tr></thead>
                        <tbody>{pagedPayouts.map((payout) => {
                          const worker = workers.find((item) => item.id === payout.worker_id)
                          const period = payout.period_start === payout.period_end
                            ? payout.period_start.slice(0, 7)
                            : `${payout.period_start.slice(0, 7)} – ${payout.period_end.slice(0, 7)}`
                          return <tr className="border-t border-slate-100" key={payout.id}>
                            <td className="p-3 font-semibold">{worker?.name || 'Worker'}</td><td className="p-3">{payout.payout_date}</td><td className="p-3">{period}</td><td className="p-3 font-bold">{formatMoney(payout.amount)}</td><td className="p-3">{payout.payment_mode.toUpperCase()} · {payout.note || '—'}</td>
                            <td className="p-3"><div className="flex gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-slate-600 hover:bg-slate-100" onClick={() => editSalaryPayout(payout)} aria-label="Edit salary payout" title="Edit"><Icon name="edit" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-red-600 hover:bg-red-50" onClick={() => deleteSalaryPayout(payout)} aria-label="Delete salary payout" title="Delete"><Icon name="trash" size={17} /></button></div></td>
                          </tr>
                        })}</tbody>
                      </table>
                      {!filteredPayouts.length && <p className="p-5 text-sm text-slate-500">No salary payouts match these filters.</p>}
                    </div>
                    <ListPagination page={payoutPage} pageSize={listPageSize} total={filteredPayouts.length} onPageChange={setPayoutPage} label="salary payouts" />
                  </div>
                </div>
              </div>
            )}

            {tab === 'holidays' && (
              <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="font-heading text-lg font-bold text-obsidian">Indian holidays & Sundays</h2><p className="mt-1 text-sm text-slate-600">Toggle paid holidays or working days. Add local/regional festivals below.</p></div>
                  <button type="button" className="btn-secondary" onClick={prepareHolidays}>Prepare 365 Days</button>
                </div>
                <form className="mt-5 grid w-full max-w-4xl min-w-0 gap-3 rounded-control border border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(8rem,0.8fr)_minmax(12rem,1.2fr)_auto_auto]" onSubmit={addHoliday}>
                  <DatePicker className="min-w-0" label="Date" value={holidayForm.date} onChange={(value) => setHolidayForm({ ...holidayForm, date: value })} required />
                  <label className="field-label min-w-0">Festival / Regional Holiday<input className="field-input min-w-0" value={holidayForm.title} onChange={(event) => setHolidayForm({ ...holidayForm, title: event.target.value })} maxLength={100} required /></label>
                  <label className="flex min-h-10 min-w-0 items-center gap-2 text-sm font-medium text-slate-700 lg:mt-7"><input className="shrink-0" type="checkbox" checked={holidayForm.isPaidHoliday} onChange={(event) => setHolidayForm({ ...holidayForm, isPaidHoliday: event.target.checked })} /> Paid holiday</label>
                  <button type="submit" className="btn-primary min-h-10 w-full px-5 py-2 sm:w-auto sm:justify-self-start lg:mt-7">Add Holiday</button>
                </form>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="field-label">Search holidays
                    <input className="field-input" type="search" value={holidaySearch} onChange={(event) => { setHolidaySearch(event.target.value); setHolidayPage(1) }} placeholder="Holiday name, date or paid status" />
                  </label>
                  <label className="field-label">Date
                    <DatePicker label="" value={holidayDateFilter} onChange={(value) => { setHolidayDateFilter(value); setHolidayPage(1) }} />
                  </label>
                  <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
                    <button type="button" className="btn-secondary min-h-10" onClick={() => { setHolidayDateFilter(today); setHolidayPage(1) }}>Today</button>
                    <button type="button" className="btn-secondary min-h-10" onClick={() => { setHolidayDateFilter(''); setHolidayPage(1) }}>All dates</button>
                    <span className="self-center text-xs text-slate-500">{filteredHolidays.length} matching holidays</span>
                  </div>
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {pagedHolidays.map((holiday) => (
                    <button type="button" key={holiday.id} onClick={() => toggleHoliday(holiday)} className={`flex min-h-16 items-center justify-between rounded-control border p-3 text-left ${holiday.is_paid_holiday ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
                      <div className="min-w-0"><p className="break-words font-semibold text-obsidian">{holiday.title}</p><p className="text-xs text-slate-500">{holiday.holiday_date}</p></div>
                      <span className={`shrink-0 text-xs font-bold ${holiday.is_paid_holiday ? 'text-emerald-700' : 'text-slate-500'}`}>{holiday.is_paid_holiday ? 'PAID ON' : 'WORKING'}</span>
                    </button>
                  ))}
                  {!filteredHolidays.length && <p className="rounded-control bg-slate-50 p-5 text-sm text-slate-500">No holidays match these filters.</p>}
                </div>
                <ListPagination page={holidayPage} pageSize={listPageSize} total={filteredHolidays.length} onPageChange={setHolidayPage} label="holidays" />
              </div>
            )}

            {tab === 'qr' && (
              <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
                <div className="space-y-5">
                  <form className="rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveQrCode}>
                    <h2 className="font-heading text-lg font-bold text-obsidian">{qrForm.id ? 'Update QR code' : 'Add QR code'}</h2>
                    <label className="field-label mt-4">Label<input className="field-input" value={qrForm.title} onChange={(event) => setQrForm({ ...qrForm, title: event.target.value })} maxLength={100} placeholder="Payment, entry, information…" required /></label>
                    <label className="field-label mt-4">Link or text<textarea className="field-input min-h-28 py-3" value={qrForm.content} onChange={(event) => setQrForm({ ...qrForm, content: event.target.value })} maxLength={2000} placeholder="https://… or any text" required /></label>
                    <button type="submit" className="btn-primary mt-4 w-full">{qrForm.id ? 'Save changes' : 'Create QR code'}</button>
                    {qrForm.id && <button type="button" className="mt-3 min-h-10 w-full text-sm font-semibold text-slate-500" onClick={() => setQrForm({ id: null, title: '', content: '' })}>Cancel edit</button>}
                  </form>
                  <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="font-bold text-obsidian">Saved QR codes ({filteredQrCodes.length})</h3>
                    </div>
                    <label className="field-label mt-3">Search QR codes
                      <input className="field-input" type="search" value={qrSearch} onChange={(event) => { setQrSearch(event.target.value); setQrPage(1) }} placeholder="Label or link/text" />
                    </label>
                    <div className="mt-3 divide-y divide-slate-100">
                      {pagedQrCodes.map((qr) => <div className="flex items-center justify-between gap-3 py-3" key={qr.id}>
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelectedQr(qr)}><span className="block truncate text-sm font-semibold text-obsidian">{qr.title}</span><span className="block truncate text-xs text-slate-500">{qr.content}</span></button>
                        <div className="flex gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-slate-600 hover:bg-slate-100" onClick={() => { setQrForm({ id: qr.id, title: qr.title, content: qr.content }); setSelectedQr(qr) }} aria-label={`Edit ${qr.title}`} title="Edit"><Icon name="edit" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-red-600 hover:bg-red-50" onClick={() => deleteQrCode(qr)} aria-label={`Delete ${qr.title}`} title="Delete"><Icon name="trash" size={17} /></button></div>
                      </div>)}
                      {!filteredQrCodes.length && <p className="py-3 text-sm text-slate-500">No QR codes match this search.</p>}
                    </div>
                    <ListPagination page={qrPage} pageSize={listPageSize} total={filteredQrCodes.length} onPageChange={setQrPage} label="QR codes" />
                  </div>
                </div>
                <div className="flex min-h-80 flex-col items-center justify-center rounded-card border border-slate-200 bg-white p-6 text-center shadow-card">
                  {selectedQr && qrImage ? <>
                    <p className="font-heading text-xl font-bold text-obsidian">{selectedQr.title}</p>
                    <img src={qrImage} alt={`QR code for ${selectedQr.title}`} className="mt-4 h-64 w-64 max-w-full rounded-control border border-slate-100 p-2" />
                    <p className="mt-3 max-w-lg break-all text-sm text-slate-500">{selectedQr.content}</p>
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                      <a className="btn-primary" href={qrImage} download={`tallygo-${selectedQr.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`}><Icon name="download" /> Download QR</a>
                      <button type="button" className="grid h-11 w-11 place-items-center rounded-control border border-slate-200 text-cobalt hover:bg-cobalt/10" onClick={shareQrCode} aria-label="Share QR code" title="Share QR"><Icon name="share" size={19} /></button>
                    </div>
                  </> : <div><span className="mx-auto grid h-14 w-14 place-items-center rounded-control bg-slate-100 text-slate-400"><Icon name="qr" size={26} /></span><p className="mt-4 font-semibold text-obsidian">Select a QR code to preview</p><p className="mt-1 text-sm text-slate-500">Download a clear image for your counter or entrance.</p></div>}
                </div>
              </div>
            )}

            {tab === 'profile' && (
              <div className="grid w-full min-w-0 gap-5 md:grid-cols-2">
                <form className="min-w-0 rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveOwnerProfile}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Account details</p>
                  <h2 className="mt-1 font-heading text-xl font-bold text-obsidian">Owner profile</h2>
                  <label className="field-label mt-5">Your name<input className="field-input" value={profileForm.name} onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })} maxLength={120} required /></label>
                  <label className="field-label mt-4">Login email<input className="field-input" type="email" value={profileForm.email} onChange={(event) => setProfileForm({ ...profileForm, email: event.target.value })} required /></label>
                  <p className="mt-3 text-sm text-slate-500">Changing your email may require confirmation from Supabase Auth.</p>
                  <button type="submit" className="btn-primary mt-5">Save profile</button>
                </form>
                <div className="min-w-0">
                  <RecoveryFactorSettings />
                </div>
              </div>
            )}

            {tab === 'support' && (
              <SupportHub
                presentation="page"
                orgName={shop.shop_name}
                planStatus={billingState?.effective_status || billingState?.billing_status}
              />
            )}

            {tab === 'subscription' && (
              <OwnerBilling
                key={openPaymentFormRequest}
                state={billingState}
                shopId={ownerShop.id}
                orgName={shop.shop_name}
                onRefresh={() => refreshBilling()}
                mode="page"
                openPaymentFormRequest={openPaymentFormRequest}
                onOpenSupport={openSupportPage}
                supportOpensPage
              />
            )}

            {tab === 'payroll' && (
              <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="font-heading text-lg font-bold text-obsidian">{monthLabel} payroll & ledger</h2><p className="mt-1 text-sm text-slate-600">Salary: {shop.salary_basis === 'actual' ? 'Actual month days' : 'Fixed 30 days'} · {Number(shop.shift_hours || 8)} shift hours</p><p className="mt-1 text-xs text-slate-500">OT / minute = monthly salary ÷ salary divisor ÷ shift hours ÷ 60. Payouts reduce the running balance on their payout date; prior unpaid balance carries forward.</p><p className="mt-1 text-xs text-slate-500">WhatsApp opens a direct chat with the balance summary. Share PDF uses the device share sheet where available; otherwise download the PDF to attach manually.</p></div>
                  <button type="button" className="btn-primary payroll-csv-button" onClick={downloadPayrollCsv}><Icon name="download" /> Download CSV</button>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="field-label">Search workers
                    <input className="field-input" type="search" value={payrollSearch} onChange={(event) => { setPayrollSearch(event.target.value); setPayrollPage(1) }} placeholder="Worker name or mobile" />
                  </label>
                  <AmountRangeFilter
                    minimum={payrollAmountMin}
                    maximum={payrollAmountMax}
                    onMinimumChange={(value) => { setPayrollAmountMin(value); setPayrollPage(1) }}
                    onMaximumChange={(value) => { setPayrollAmountMax(value); setPayrollPage(1) }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">{filteredPayrollRows.length} matching worker payroll records</p>
                <div className="mt-5 space-y-3 lg:hidden">
                  {pagedPayrollRows.map((row) => (
                    <article className="payroll-worker-card rounded-control border border-slate-200 p-4" key={row.worker.id}>
                      <div className="flex flex-col gap-2 min-[360px]:flex-row min-[360px]:items-start min-[360px]:justify-between">
                        <div className="min-w-0"><p className="break-words font-bold text-obsidian">{row.worker.name}</p><p className="mt-1 text-xs text-slate-500">{row.presentDays} present · {row.paidHolidays} paid holidays · {row.halfDays} half days</p></div>
                        <div className="flex min-w-0 items-center justify-between gap-2 min-[360px]:block min-[360px]:shrink-0 min-[360px]:text-right"><p className="text-[11px] text-slate-500 min-[360px]:text-xs">Net pending</p><p className="whitespace-nowrap text-xs font-bold text-obsidian min-[360px]:text-sm">{formatMoney(row.net)}</p></div>
                      </div>
                      <dl className="payroll-mobile-details mt-3 grid grid-cols-1 gap-x-3 gap-y-2 min-[250px]:grid-cols-2">
                        {[
                          ['Earned', formatMoney(row.grossEarnings)],
                          ['Carry-forward', formatMoney(row.carryForward)],
                          ['Advances', formatMoney(row.totalAdvances)],
                          ['Salary paid', formatMoney(row.salaryPaid)],
                          ['Worked', formatDuration(row.workedMinutes)],
                          ['Overtime', formatDuration(row.overtimeMinutes)],
                        ].map(([label, amount]) => (
                          <div className="min-w-0" key={label}>
                            <dt className="whitespace-nowrap text-[11px] leading-4 text-slate-500">{label}</dt>
                            <dd className="mt-0.5 whitespace-nowrap text-[11px] font-semibold leading-4 tabular-nums text-obsidian">{amount}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-cobalt hover:bg-cobalt/10" disabled={slipBusyWorker === row.worker.id} onClick={() => downloadSalarySlip(row)} aria-label="Download PDF slip" title="Download PDF"><Icon name="pdf" size={18} /></button>
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-cobalt hover:bg-cobalt/10" disabled={slipBusyWorker === row.worker.id} onClick={() => shareSalarySlip(row)} aria-label="Share PDF" title="Share PDF"><Icon name="share" size={18} /></button>
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-slate-200 text-emerald-700 hover:bg-emerald-50" onClick={() => openWorkerWhatsApp(row)} aria-label="Open WhatsApp" title="WhatsApp"><Icon name="whatsapp" size={21} /></button>
                      </div>
                    </article>
                  ))}
                  {!filteredPayrollRows.length && <p className="rounded-control bg-slate-50 p-5 text-sm text-slate-500">No worker payroll matches these filters.</p>}
                </div>
                <div className="mt-5 hidden overflow-x-auto lg:block">
                  <table className="min-w-[1400px] w-full whitespace-nowrap text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Worker</th><th className="p-4">Present / half</th><th className="p-4">Paid holidays</th><th className="p-4">Worked</th><th className="p-4">Early going</th><th className="p-4">Gross earned</th><th className="p-4">OT / pay</th><th className="p-4">Carry forward</th><th className="p-4">Advances</th><th className="p-4">Salary paid</th><th className="p-4">Net pending</th><th className="p-4">Slip / share</th></tr></thead>
                    <tbody>{pagedPayrollRows.map((row) => (
                      <tr className="border-t border-slate-100" key={row.worker.id}>
                        <td className="p-4 font-semibold">{row.worker.name}{row.autoClockOutCount > 0 && <span className="ml-2 text-xs font-normal text-amber-800">{row.autoClockOutCount} missed clock-out</span>}</td><td className="p-4">{row.presentDays} / {row.halfDays}</td><td className="p-4">{row.paidHolidays}</td><td className="p-4">{formatDuration(row.workedMinutes)}</td><td className="p-4">{row.earlyGoingCount} · {formatDuration(row.earlyLeaveMinutes)}</td><td className="p-4">{formatMoney(row.grossEarnings)}</td><td className="p-4">{formatDuration(row.overtimeMinutes)} · {formatMoney(row.overtime)}</td><td className="p-4">{formatMoney(row.carryForward)}</td><td className="p-4">{formatMoney(row.totalAdvances)}</td><td className="p-4">{formatMoney(row.salaryPaid)}</td><td className="p-4 font-bold">{formatMoney(row.net)}</td>
                        <td className="p-4"><div className="flex min-w-32 gap-1"><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-cobalt hover:bg-cobalt/10" disabled={slipBusyWorker === row.worker.id} onClick={() => downloadSalarySlip(row)} aria-label="Download PDF slip" title="Download PDF"><Icon name="pdf" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-cobalt hover:bg-cobalt/10" disabled={slipBusyWorker === row.worker.id} onClick={() => shareSalarySlip(row)} aria-label="Share PDF" title="Share PDF"><Icon name="share" size={17} /></button><button type="button" className="grid h-8 w-8 place-items-center rounded-control text-emerald-700 hover:bg-emerald-50" onClick={() => openWorkerWhatsApp(row)} aria-label="Open WhatsApp" title="WhatsApp"><Icon name="whatsapp" size={21} /></button></div></td>
                      </tr>
                    ))}</tbody>
                  </table>
                  {!filteredPayrollRows.length && <p className="p-5 text-sm text-slate-500">No worker payroll matches these filters.</p>}
                </div>
                <ListPagination page={payrollPage} pageSize={listPageSize} total={filteredPayrollRows.length} onPageChange={setPayrollPage} label="worker payroll records" />
              </div>
            )}
        </>
      </section>
      {dashboardPopup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-obsidian/45 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label={dashboardPopupTitles[dashboardPopup]}>
          <button type="button" className="absolute inset-0 cursor-default" aria-label="Close details" onClick={() => setDashboardPopup(null)} />
          <div className="owner-dashboard-popup dashboard-popup-panel relative w-full max-w-2xl overflow-hidden rounded-card border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="min-w-0 pr-2">
                <h3 className="break-words font-heading text-lg font-bold text-obsidian">{dashboardPopupTitles[dashboardPopup]}</h3>
                <p className="mt-1 text-xs text-slate-500">{dashboardPopupRows.length} record{dashboardPopupRows.length === 1 ? '' : 's'}</p>
              </div>
              <button type="button" className="grid h-10 w-10 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-obsidian" onClick={() => setDashboardPopup(null)} aria-label="Close" title="Close"><Icon name="close" size={20} /></button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto px-5">
              {paginateItems(dashboardPopupRows, dashboardPopupPage, listPageSize).map((row) => (
                <div key={row.id} className="flex items-start justify-between gap-4 border-b border-slate-100 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-obsidian">{row.primary}</p>
                    <p className="mt-1 break-words text-xs text-slate-500">{row.secondary}</p>
                  </div>
                  <span className="max-w-[42%] break-words rounded-full bg-slate-100 px-3 py-1.5 text-right text-xs font-bold text-slate-700">{row.value}</span>
                </div>
              ))}
              {!dashboardPopupRows.length && <p className="py-10 text-center text-sm text-slate-500">No records found.</p>}
            </div>
            {dashboardPopupRows.length > listPageSize && (
              <div className="px-5 pb-4">
                <ListPagination page={dashboardPopupPage} pageSize={listPageSize} total={dashboardPopupRows.length} onPageChange={setDashboardPopupPage} label="records" />
              </div>
            )}
          </div>
        </div>
      )}
      {entryPopupModal}
      </div>
      <nav className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur lg:hidden" aria-label="Mobile navigation">
        <span
          className="mobile-bottom-nav-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${moreOpen || !['dashboard', 'attendance', 'workers'].includes(tab) ? 300 : tab === 'dashboard' ? 0 : tab === 'attendance' ? 100 : 200}%)` }}
        />
        {tabs.filter(([id]) => ['dashboard', 'attendance', 'workers'].includes(id)).map(([id, label, icon]) => (
          <button type="button" key={id} onClick={() => { setTab(id); setMoreOpen(false) }} className={`mobile-bottom-nav-item relative z-[1] flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold max-[320px]:text-[10px] ${tab === id ? 'mobile-bottom-nav-active text-cobalt' : 'text-slate-500'}`}>
            <span className="mobile-bottom-nav-icon grid h-8 w-8 place-items-center rounded-full"><Icon name={icon} size={18} /></span>
            <span className="mobile-bottom-nav-label">{label}</span>
          </button>
        ))}
        <button type="button" onClick={openMoreMenu} className={`mobile-bottom-nav-item relative z-[1] flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold max-[320px]:text-[10px] ${moreOpen || !['dashboard', 'attendance', 'workers'].includes(tab) ? 'mobile-bottom-nav-active text-cobalt' : 'text-slate-500'}`}>
          <span className="mobile-bottom-nav-icon grid h-8 w-8 place-items-center rounded-full text-xl leading-none" aria-hidden="true">···</span>
          <span className="mobile-bottom-nav-label">More</span>
        </button>
      </nav>
      <ConfirmModal
        open={Boolean(confirmRequest)}
        title={confirmRequest?.title}
        message={confirmRequest?.message}
        confirmLabel={confirmRequest?.confirmLabel}
        onCancel={() => setConfirmRequest(null)}
        onConfirm={() => confirmRequest?.onConfirm()}
      />
      <StatusModal open={Boolean(error)} type="error" title="Unable to update" message={error} onClose={() => setError('')} actionLabel="Try again" />
      <StatusModal open={Boolean(notice)} type="success" title="Update complete" message={notice} onClose={() => setNotice('')} actionLabel="OK" />
      <SupportHub open={supportOpen} onClose={closeSupportHub} orgName={shop.shop_name} planStatus={billingState?.effective_status || billingState?.billing_status} />
    </main>
  )
}
