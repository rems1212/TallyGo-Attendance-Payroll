import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/ui/Icon'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import {
  calculateLateMinutes,
  calculateAttendanceEarnings,
  calculateWorkedMinutes,
  calculateNetSalary,
  calculateOvertimeMinutes,
  calculatePerDayRate,
  calculatePerMinuteRate,
  formatDuration,
} from '../../utils/payroll'
import { getIndiaDate } from '../../utils/date'

const workerColumns = 'id,shop_id,name,mobile,monthly_salary,per_day_rate,piece_rate,is_active,created_at,updated_at'

const tabs = [
  ['dashboard', 'Dashboard', 'dashboard'],
  ['attendance', 'Attendance', 'camera'],
  ['workers', 'Workers', 'users'],
  ['qr', 'QR Codes', 'qr'],
  ['shop', 'Shop settings', 'store'],
  ['advances', 'Advances', 'wallet'],
  ['holidays', 'Holidays', 'calendar'],
  ['payroll', 'Payroll', 'download'],
  ['profile', 'Owner profile', 'profile'],
]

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

function formatTime(value) {
  return value
    ? new Date(value).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
    : '—'
}

function isMobileDevice() {
  if (navigator.userAgentData?.mobile) return true
  if (/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)) return true
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

function MetricCard({ label, value, icon }) {
  return (
    <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {icon && <span className="text-cobalt"><Icon name={icon} size={17} /></span>}
      </div>
      <p className="mt-2 text-lg font-bold text-obsidian">{value}</p>
    </div>
  )
}

function AutoClockOutBadge() {
  return <span className="mt-1 inline-flex max-w-full rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold leading-4 text-amber-900">Auto Clock-Out • Missed</span>
}

export default function OwnerDashboard() {
  const { ownerShop, logoutOwner, refreshAccount, session } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState('dashboard')
  const [shop, setShop] = useState(ownerShop || {})
  const [selectedMonth, setSelectedMonth] = useState(() => getIndiaDate().slice(0, 7))
  const [attendanceDateFilter, setAttendanceDateFilter] = useState('')
  const [attendanceTypeFilter, setAttendanceTypeFilter] = useState('all')
  const [year, month] = selectedMonth.split('-').map(Number)
  const currentDate = new Date(year, month - 1, 1)
  const monthLabel = currentDate.toLocaleString('en-IN', { month: 'long', year: 'numeric' })
  const [moreOpen, setMoreOpen] = useState(false)
  const [workers, setWorkers] = useState([])
  const [attendance, setAttendance] = useState([])
  const [todayAttendanceData, setTodayAttendanceData] = useState([])
  const [advances, setAdvances] = useState([])
  const [holidays, setHolidays] = useState([])
  const [qrCodes, setQrCodes] = useState([])
  const [selfieUrls, setSelfieUrls] = useState({})
  const [workerSearch, setWorkerSearch] = useState('')
  const [selectedWorker, setSelectedWorker] = useState(null)
  const [selectedQr, setSelectedQr] = useState(null)
  const [qrImageState, setQrImageState] = useState({ id: null, url: '' })
  const qrImage = qrImageState.id === selectedQr?.id && qrImageState.content === selectedQr?.content
    ? qrImageState.url
    : ''
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [profileForm, setProfileForm] = useState({
    name: session?.user?.user_metadata?.full_name || '',
    email: session?.user?.email || '',
  })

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
        const [year, month] = selectedMonth.split('-').map(Number)
        const monthStart = `${selectedMonth}-01`
        const monthEnd = `${selectedMonth}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
        const todayDate = getIndiaDate()
        const [shopResult, workersResult, attendanceResult, advancesResult, holidaysResult, qrResult, todayResult] =
          await Promise.all([
            supabase.from('shops').select('*').eq('id', ownerShop.id).single(),
            supabase.from('workers').select(workerColumns).eq('shop_id', ownerShop.id).order('name'),
            supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).gte('att_date', monthStart).lte('att_date', monthEnd).order('att_date', { ascending: false }),
            supabase.from('advances').select('*').eq('shop_id', ownerShop.id).gte('adv_date', monthStart).lte('adv_date', monthEnd).order('adv_date', { ascending: false }),
            supabase.from('shop_holidays').select('*').eq('shop_id', ownerShop.id).gte('holiday_date', monthStart).lte('holiday_date', monthEnd).order('holiday_date'),
            supabase.from('qr_codes').select('*').eq('shop_id', ownerShop.id).order('created_at', { ascending: false }),
            supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).eq('att_date', todayDate),
          ])
        const failed = [shopResult.error, workersResult.error, attendanceResult.error, advancesResult.error, holidaysResult.error, qrResult.error, todayResult.error].find(Boolean)
        if (failed) throw failed
        if (!active) return
        setShop(shopResult.data)
        localStorage.setItem('tallygo_shop_name', shopResult.data.shop_name)
        setWorkers(workersResult.data || [])
        setAttendance(attendanceResult.data || [])
        setTodayAttendanceData(todayResult.data || [])
        setAdvances(advancesResult.data || [])
        setHolidays(holidaysResult.data || [])
        setQrCodes(qrResult.data || [])
      } catch (caughtError) {
        if (active) setError(caughtError?.message || 'Unable to load the workspace.')
      } finally {
        if (active && showLoading) setLoading(false)
      }
    }
    void load()
    const refreshInterval = window.setInterval(() => { void load(false) }, 60000)
    return () => {
      active = false
      window.clearInterval(refreshInterval)
    }
  }, [ownerShop?.id, selectedMonth])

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
    if (!window.confirm(`Remove ${worker.name} from the active roster? Attendance and payroll history will be retained.`)) return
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
    if (!window.confirm(`Delete attendance for ${worker?.name || 'this worker'} on ${record.att_date}?`)) return
    const { error: deleteError } = await supabase.from('attendance').delete().eq('id', record.id)
    if (deleteError) {
      setError(deleteError.message || 'Unable to delete attendance.')
      return
    }
    setAttendance((current) => current.filter((item) => item.id !== record.id))
    setNotice('Attendance entry deleted.')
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
    if (!window.confirm(`Delete QR code "${qr.title}"?`)) return
    const { error: deleteError } = await supabase.from('qr_codes').delete().eq('id', qr.id)
    if (deleteError) {
      setError(deleteError.message || 'Unable to delete QR code.')
      return
    }
    setQrCodes((current) => current.filter((item) => item.id !== qr.id))
    if (selectedQr?.id === qr.id) setSelectedQr(null)
    setNotice('QR code deleted.')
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
      const { error: insertError } = await supabase.from('advances').insert({
        shop_id: ownerShop.id,
        worker_id: advanceForm.workerId,
        adv_date: advanceForm.date,
        amount: Number(advanceForm.amount),
        note: advanceForm.note || null,
      })
      if (insertError) throw insertError
      setAdvanceForm({ workerId: '', date: getIndiaDate(), amount: '', note: '' })
      setNotice('Advance saved.')
      const { data, error: loadError } = await supabase.from('advances').select('*').eq('shop_id', ownerShop.id).order('adv_date', { ascending: false })
      if (loadError) throw loadError
      setAdvances(data || [])
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to save the advance.')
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
    return workers.map((worker) => {
      const workerAttendance = attendance.filter((item) => item.worker_id === worker.id)
      const presentRecords = workerAttendance.filter((item) => item.status === 'present')
      const presentDays = presentRecords.length
      const paidHolidays = holidays.filter((holiday) => (
        holiday.is_paid_holiday &&
        holiday.holiday_date <= getIndiaDate() &&
        !workerAttendance.some((item) => item.att_date === holiday.holiday_date && item.status === 'present')
      )).length
      const workerPieces = workerAttendance
        .reduce((sum, item) => sum + Number(item.pieces_done || 0), 0)
      const overtime = workerAttendance
        .reduce((sum, item) => sum + (item.auto_clock_out ? 0 : Number(item.overtime_amt || 0)), 0)
      const overtimeMinutes = workerAttendance
        .reduce((sum, item) => sum + (item.auto_clock_out ? 0 : Number(item.overtime_minutes || 0)), 0)
      const workedMinutes = presentRecords.reduce((sum, item) => (
        sum + Number(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))
      ), 0)
      const earlyLeaveMinutes = presentRecords.reduce((sum, item) => sum + Number(item.early_leave_minutes || 0), 0)
      const autoClockOutCount = presentRecords.filter((item) => item.auto_clock_out).length
      const lateMinutes = workerAttendance.reduce((sum, item) => (
        sum + calculateLateMinutes(
          item.check_in_time,
          item.att_date,
          shop.shift_start,
          Number(shop.late_allowance_minutes ?? 30),
        )
      ), 0)
      const totalAdvances = advances
        .filter((item) => item.worker_id === worker.id)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0)
      const perDay = calculatePerDayRate(worker.monthly_salary, shop.salary_basis, year, month)
      const presentEarnings = presentRecords.reduce((sum, item) => (
        sum + Number(item.earned_amount ?? perDay)
      ), 0)
      const net = calculateNetSalary({
        payableDays: paidHolidays,
        perDayRate: perDay,
        earnedAmount: presentEarnings,
        pieces: workerPieces,
        pieceRate: worker.piece_rate,
        overtimeAmount: overtime,
        totalAdvances,
      })
      const perMinute = calculatePerMinuteRate(worker.monthly_salary, shop.salary_basis, year, month, Number(shop.shift_hours || 8))
      return {
        worker,
        presentDays,
        paidHolidays,
        presentEarnings,
        workedMinutes,
        earlyLeaveMinutes,
        autoClockOutCount,
        workerPieces,
        overtime,
        overtimeMinutes,
        lateMinutes,
        totalAdvances,
        perDay,
        perMinute,
        net,
      }
    })
  }, [workers, attendance, holidays, advances, shop.salary_basis, shop.shift_start, shop.shift_hours, shop.late_allowance_minutes, year, month])

  const today = getIndiaDate()
  const todayAttendance = todayAttendanceData
  const presentToday = todayAttendance.filter((item) => item.status === 'present').length
  const lateToday = todayAttendance.filter((item) => calculateLateMinutes(
    item.check_in_time,
    item.att_date,
    shop.shift_start,
    Number(shop.late_allowance_minutes ?? 30),
  ) > 0).length
  const overtimeToday = todayAttendance.reduce((sum, item) => sum + (item.auto_clock_out ? 0 : Number(item.overtime_amt || 0)), 0)
  const absentToday = Math.max(0, workers.filter((worker) => worker.is_active).length - presentToday)
  const monthlyOvertime = attendance.reduce((sum, item) => sum + (item.auto_clock_out ? 0 : Number(item.overtime_amt || 0)), 0)
  const autoClockOutsToday = todayAttendance.filter((item) => item.auto_clock_out).length
  const monthlyAdvances = advances.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const estimatedPayable = payrollRows.reduce((sum, row) => sum + row.net, 0)
  const workerDetail = selectedWorker
    ? payrollRows.find((row) => row.worker.id === selectedWorker.id)
    : null
  const daysInMonth = new Date(year, month, 0).getDate()
  const calendarDays = Array.from({ length: daysInMonth }, (_, index) => {
    const day = String(index + 1).padStart(2, '0')
    return `${selectedMonth}-${day}`
  })
  const attendanceRows = attendance.filter((record) => (
    (!attendanceDateFilter || record.att_date === attendanceDateFilter) &&
    (attendanceTypeFilter === 'all' || (attendanceTypeFilter === 'auto' && record.auto_clock_out))
  ))

  function downloadPayrollCsv() {
    const header = ['Worker', 'Mobile', 'Present Days', 'Paid Holidays', 'Late Duration', 'Worked Duration', 'Early Leave Duration', 'Early Leave Earnings', 'Auto Clock-Outs', 'Per Day', 'Per Minute', 'Pieces', 'Overtime Duration', 'Overtime Pay', 'Advances', 'Net Salary']
    const rows = payrollRows.map(({ worker, presentDays, paidHolidays, lateMinutes, workedMinutes, earlyLeaveMinutes, presentEarnings, autoClockOutCount, perDay, perMinute, workerPieces, overtimeMinutes, overtime, totalAdvances, net }) => [
      worker.name, worker.mobile, presentDays, paidHolidays, formatDuration(lateMinutes), formatDuration(workedMinutes), formatDuration(earlyLeaveMinutes), presentEarnings.toFixed(2), autoClockOutCount, perDay.toFixed(2), perMinute.toFixed(4), workerPieces, formatDuration(overtimeMinutes), overtime.toFixed(2), totalAdvances.toFixed(2), net.toFixed(2),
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

  return (
    <main className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-control text-slate-700 hover:bg-slate-100 lg:hidden" aria-label="Open navigation" onClick={() => setMoreOpen(true)}>
              <span className="text-xl" aria-hidden="true">☰</span>
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-heading text-lg font-bold text-obsidian">{shop.shop_name || 'Your Workspace'}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className="btn-secondary min-h-10 px-3" onClick={() => setTab('profile')}>
              <Icon name="profile" size={17} /><span className="hidden sm:inline">Profile</span>
            </button>
            <button type="button" className="btn-secondary min-h-10 px-3" onClick={logout}>Logout</button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1600px]">
        {moreOpen && <button className="fixed inset-0 z-40 bg-obsidian/35 lg:hidden" aria-label="Close navigation" onClick={() => setMoreOpen(false)} />}
        <aside className={`${moreOpen ? 'fixed inset-y-0 left-0 z-50 block w-72 shadow-2xl' : 'hidden'} border-r border-slate-200 bg-white lg:sticky lg:top-[68px] lg:block lg:h-[calc(100vh-68px)] lg:w-60 lg:shrink-0`}>
          <div className="flex h-full flex-col overflow-y-auto p-3">
            <div className="mb-3 flex items-center justify-between px-3 py-2 lg:hidden">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Workspace menu</span>
              <button type="button" className="grid h-9 w-9 place-items-center rounded-control hover:bg-slate-100" onClick={() => setMoreOpen(false)} aria-label="Close navigation">×</button>
            </div>
            <nav className="space-y-1" aria-label="Owner sections">
              {tabs.map(([id, label, icon]) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => { setTab(id); setMoreOpen(false) }}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold transition ${tab === id ? 'bg-cobalt/10 text-cobalt' : 'text-slate-600 hover:bg-slate-50 hover:text-obsidian'}`}
                >
                  <Icon name={icon} size={18} /> {label}
                </button>
              ))}
            </nav>
            <div className="mt-auto rounded-control bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-700">Payroll period</p>
              <p className="mt-1 text-xs text-slate-500">{monthLabel}</p>
            </div>
          </div>
        </aside>

      <section className="min-w-0 flex-1 p-4 pb-24 sm:p-6 sm:pb-24">
        {error && <p role="alert" className="mb-4 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-control border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
        {loading ? (
          <p className="rounded-card border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading workspace...</p>
        ) : (
          <>
            {['dashboard', 'attendance', 'workers', 'payroll'].includes(tab) && (
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Selected period</p>
                  <h2 className="mt-1 font-heading text-xl font-bold text-obsidian">{monthLabel}</h2>
                </div>
                <label className="field-label w-full sm:w-52">Month
                  <input className="field-input" type="month" value={selectedMonth} onChange={(event) => { if (event.target.value) { setSelectedMonth(event.target.value); setAttendanceDateFilter('') } }} />
                </label>
                {tab === 'attendance' && <button type="button" className="btn-secondary min-h-12" onClick={() => { setSelectedMonth(today.slice(0, 7)); setAttendanceDateFilter(today) }}>Today</button>}
              </div>
            )}

            {tab === 'dashboard' && (
              <div className="space-y-5">
                <div>
                  <p className="text-sm text-slate-600">A quick overview of your team and payroll.</p>
                  <h2 className="mt-1 font-heading text-2xl font-bold text-obsidian">{shop.shop_name || 'Your workspace'}</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <MetricCard label="Total workers" value={workers.filter((worker) => worker.is_active).length} icon="users" />
                  <MetricCard label="Present today" value={presentToday} icon="camera" />
                  <MetricCard label="Absent today" value={absentToday} icon="calendar" />
                  <MetricCard label="Late arrivals" value={lateToday} icon="clock" />
                  <MetricCard label="Overtime today" value={formatMoney(overtimeToday)} icon="clock" />
                  <MetricCard label="Missed clock-outs today" value={autoClockOutsToday} icon="clock" />
                  <MetricCard label="Month overtime" value={formatMoney(monthlyOvertime)} icon="clock" />
                  <MetricCard label="Advances" value={formatMoney(monthlyAdvances)} icon="wallet" />
                  <MetricCard label="Est. payable" value={formatMoney(estimatedPayable)} icon="download" />
                </div>
                <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                  <div className="flex items-center justify-between gap-3">
                    <div><h3 className="font-heading text-lg font-bold text-obsidian">Recent attendance</h3><p className="mt-1 text-sm text-slate-500">Latest check-ins and check-outs this month</p></div>
                    <button type="button" className="text-sm font-bold text-cobalt" onClick={() => setTab('attendance')}>View all</button>
                  </div>
                  <div className="mt-4 divide-y divide-slate-100">
                    {attendance.slice(0, 6).length ? attendance.slice(0, 6).map((record) => {
                      const worker = workers.find((item) => item.id === record.worker_id)
                      return <div key={record.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                        <div><p className="font-semibold text-obsidian">{worker?.name || 'Worker'}</p><p className="text-xs text-slate-500">{record.att_date} · In {formatTime(record.check_in_time)}{record.check_out_time ? ` · Out ${formatTime(record.check_out_time)}` : ''}</p></div>
                        <span className="flex flex-col items-end gap-1"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold capitalize text-emerald-700">{record.status}</span>{record.auto_clock_out && <AutoClockOutBadge />}</span>
                      </div>
                    }) : <p className="py-4 text-sm text-slate-500">No attendance for this month yet.</p>}
                  </div>
                </div>
              </div>
            )}

            {tab === 'shop' && (
              <form className="grid gap-5 rounded-card border border-slate-200 bg-white p-5 shadow-card lg:grid-cols-2" onSubmit={saveShop}>
                <label className="field-label">Shop / Showroom / Factory Name
                  <input className="field-input" value={shop.shop_name || ''} onChange={(event) => setShop({ ...shop, shop_name: event.target.value })} required />
                </label>
                <label className="field-label">Business Category
                  <select className="field-input" value={shop.business_type || 'shop'} onChange={(event) => setShop({ ...shop, business_type: event.target.value })}>
                    <option value="shop">Shop</option><option value="showroom">Showroom</option><option value="factory">Factory</option>
                  </select>
                </label>
                <label className="field-label">Shift Start
                  <input className="field-input" type="time" value={String(shop.shift_start || '').slice(0, 5)} onChange={(event) => setShop({ ...shop, shift_start: event.target.value })} required />
                </label>
                <label className="field-label">Shift End
                  <input className="field-input" type="time" value={String(shop.shift_end || '').slice(0, 5)} onChange={(event) => setShop({ ...shop, shift_end: event.target.value })} required />
                </label>
                <label className="field-label">Shift Hours
                  <input className="field-input" type="number" min="1" max="24" step="0.25" value={shop.shift_hours ?? 8} onChange={(event) => setShop({ ...shop, shift_hours: event.target.value })} required />
                </label>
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
                  <select className="field-input" value={shop.location_mode || 'fixed'} onChange={(event) => setShop({ ...shop, location_mode: event.target.value })}>
                    <option value="fixed">Fixed Location (50m Geofence)</option>
                    <option value="random">Random Location (Anywhere)</option>
                  </select>
                </label>
                <label className="field-label">Salary Calculation Basis
                  <select className="field-input" value={shop.salary_basis || 'fixed30'} onChange={(event) => setShop({ ...shop, salary_basis: event.target.value })}>
                    <option value="fixed30">Fixed 30 Days</option>
                    <option value="actual">Actual Month Days</option>
                  </select>
                </label>
                <div className="lg:col-span-2 rounded-control border border-slate-200 p-4">
                  <p className="text-sm font-bold text-obsidian">Shop GPS location</p>
                  <p className="mt-1 text-sm text-slate-600">Use a mobile phone while standing inside the shop. Accuracy below 30 m is recommended.</p>
                  <button type="button" className="btn-secondary mt-4" onClick={setCurrentLocation}><Icon name="location" /> Set Current Shop Location</button>
                  {gpsMessage && <p className="mt-3 text-sm font-medium text-cobalt">{gpsMessage}</p>}
                  {gpsAccuracy !== null && <p className="mt-1 text-xs text-slate-500">GPS accuracy: {gpsAccuracy} m</p>}
                  {shop.shop_lat && shop.shop_lng && <p className="mt-2 text-xs tabular-nums text-slate-500">{Number(shop.shop_lat).toFixed(6)}, {Number(shop.shop_lng).toFixed(6)}</p>}
                </div>
                <button type="submit" className="btn-primary lg:col-span-2">Save Shop Settings</button>
              </form>
            )}

            {tab === 'workers' && (
              <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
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
                  <label className="field-label">Search workers
                    <input className="field-input" type="search" placeholder="Name or mobile number" value={workerSearch} onChange={(event) => setWorkerSearch(event.target.value)} />
                  </label>
                  <div className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-card">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Worker</th><th className="p-4">Mobile</th><th className="p-4">Salary</th><th className="p-4">Status</th><th className="p-4">Actions</th></tr></thead>
                      <tbody>{workers.filter((worker) => `${worker.name} ${worker.mobile}`.toLowerCase().includes(workerSearch.toLowerCase())).map((worker) => (
                        <tr className="border-t border-slate-100" key={worker.id}>
                          <td className="p-4 font-semibold">{worker.name}</td><td className="p-4 tabular-nums">{worker.mobile}</td><td className="p-4 tabular-nums">{formatMoney(worker.monthly_salary)}</td>
                          <td className="p-4"><span className={`rounded-full px-2 py-1 text-xs ${worker.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{worker.is_active ? 'Active' : 'Inactive'}</span></td>
                          <td className="p-4"><div className="flex flex-wrap gap-3"><button type="button" className="font-semibold text-cobalt" onClick={() => setSelectedWorker(worker)}>View</button><button type="button" className="font-semibold text-cobalt" onClick={() => editWorker(worker)}>Edit</button>{worker.is_active && <button type="button" className="font-semibold text-red-600" onClick={() => deactivateWorker(worker)}>Remove</button>}</div></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
                {workerDetail && selectedWorker && (
                  <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Worker profile</p><h3 className="mt-1 font-heading text-xl font-bold text-obsidian">{selectedWorker.name}</h3><p className="mt-1 text-sm text-slate-500">Added {new Date(selectedWorker.created_at).toLocaleString('en-IN')} · {selectedWorker.mobile}</p>{selectedWorker.updated_at && <p className="mt-1 text-xs text-slate-400">Last updated {new Date(selectedWorker.updated_at).toLocaleString('en-IN')}</p>}</div>
                      <div className="flex gap-2"><button type="button" className="btn-secondary min-h-10 px-3" onClick={() => editWorker(selectedWorker)}>Edit</button>{selectedWorker.is_active && <button type="button" className="btn-secondary min-h-10 border-red-200 px-3 text-red-600" onClick={() => deactivateWorker(selectedWorker)}>Remove</button>}<button type="button" className="btn-secondary min-h-10 px-3" onClick={() => setSelectedWorker(null)}>Close</button></div>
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
                      <MetricCard label="Advances" value={formatMoney(workerDetail.totalAdvances)} />
                      <MetricCard label="Net payable" value={formatMoney(workerDetail.net)} />
                    </div>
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
                <div className="flex flex-wrap gap-3">
                  <label className="field-label block w-full max-w-xs">Filter by date
                    <input className="field-input" type="date" value={attendanceDateFilter} onChange={(event) => { setAttendanceDateFilter(event.target.value); if (event.target.value) setSelectedMonth(event.target.value.slice(0, 7)) }} />
                  </label>
                  <label className="field-label block w-full max-w-xs">Clock-out type
                    <select className="field-input" value={attendanceTypeFilter} onChange={(event) => setAttendanceTypeFilter(event.target.value)}>
                      <option value="all">All attendance</option>
                      <option value="auto">Auto Clock-Out • Missed</option>
                    </select>
                  </label>
                </div>
                <form className="rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveAttendance}>
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-heading text-lg font-bold text-obsidian">{attendanceForm.id ? 'Edit attendance' : 'Manual attendance'}</h2><p className="mt-1 text-sm text-slate-500">Add or correct a worker record. Clock times are optional for absent/holiday records.</p></div>{attendanceForm.id && <button type="button" className="text-sm font-semibold text-slate-500" onClick={() => setAttendanceForm({ id: null, workerId: '', date: getIndiaDate(), checkIn: '', checkOut: '', status: 'present', pieces: '0', overtimeMinutes: '0', autoClockOut: false })}>Cancel edit</button>}</div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="field-label">Worker<select className="field-input" value={attendanceForm.workerId} onChange={(event) => setAttendanceForm({ ...attendanceForm, workerId: event.target.value })} required><option value="">Select worker</option>{workers.map((worker) => <option value={worker.id} key={worker.id}>{worker.name}</option>)}</select></label>
                    <label className="field-label">Date<input className="field-input" type="date" value={attendanceForm.date} onChange={(event) => setAttendanceForm({ ...attendanceForm, date: event.target.value })} required /></label>
                    <label className="field-label">Status<select className="field-input" value={attendanceForm.status} onChange={(event) => setAttendanceForm({ ...attendanceForm, status: event.target.value })}><option value="present">Present</option><option value="absent">Absent</option><option value="holiday">Holiday</option></select></label>
                    <label className="field-label">Pieces<input className="field-input" type="number" min="0" step="1" value={attendanceForm.pieces} onChange={(event) => setAttendanceForm({ ...attendanceForm, pieces: event.target.value })} /></label>
                    <label className="field-label">Clock in<input className="field-input" type="datetime-local" value={attendanceForm.checkIn} onChange={(event) => setAttendanceForm({ ...attendanceForm, checkIn: event.target.value })} /></label>
                    <label className="field-label">Clock out<input className="field-input" type="datetime-local" value={attendanceForm.checkOut} onChange={(event) => setAttendanceForm({ ...attendanceForm, checkOut: event.target.value })} /></label>
                    {!attendanceForm.checkOut && <label className="field-label">Manual overtime minutes<input className="field-input" type="number" min="0" step="1" value={attendanceForm.overtimeMinutes} onChange={(event) => setAttendanceForm({ ...attendanceForm, overtimeMinutes: event.target.value })} /></label>}
                    <div className="flex items-end"><button type="submit" className="btn-primary w-full">{attendanceForm.id ? 'Update entry' : 'Add entry'}</button></div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">Photo clock-ins/outs are securely stored for worker-captured records. Manual records are clearly identified by missing photos.</p>
                </form>

                <div className="space-y-3 md:hidden">
                  {attendanceRows.map((item) => {
                    const worker = workers.find((entry) => entry.id === item.worker_id)
                    const lateMinutes = calculateLateMinutes(item.check_in_time, item.att_date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30))
                    const dailyNet = getAttendanceNet(item, worker)
                    return <article className="rounded-card border border-slate-200 bg-white p-4 shadow-card" key={item.id}>
                      <div className="flex gap-3">
                        <div className="flex shrink-0 gap-1">
                          {item.selfie_path && selfieUrls[item.selfie_path] ? <img src={selfieUrls[item.selfie_path]} alt={`${worker?.name || 'Worker'} clock-in`} title="Clock-in photo" className="h-14 w-14 rounded-control object-cover" /> : <span className="grid h-14 w-14 place-items-center rounded-control bg-slate-100 text-xs text-slate-500">No photo</span>}
                          {item.selfie_out_path && selfieUrls[item.selfie_out_path] && <img src={selfieUrls[item.selfie_out_path]} alt={`${worker?.name || 'Worker'} clock-out`} title="Clock-out photo" className="h-14 w-14 rounded-control object-cover" />}
                        </div>
                        <div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><p className="truncate font-bold text-obsidian">{worker?.name || 'Worker'}</p><span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold capitalize text-emerald-700">{item.status}</span></div><p className="mt-1 text-xs text-slate-500">{item.att_date} · In {formatTime(item.check_in_time)} · Out {formatTime(item.check_out_time)}</p>{item.auto_clock_out && <AutoClockOutBadge />}<p className="mt-1 text-xs text-slate-600">Worked {formatDuration(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))} · Late {formatDuration(lateMinutes)} · OT {formatDuration(item.auto_clock_out ? 0 : item.overtime_minutes)} ({formatMoney(item.auto_clock_out ? 0 : item.overtime_amt)})</p>{item.early_leave_minutes > 0 && <p className="mt-1 text-xs text-amber-700">Early leave {formatDuration(item.early_leave_minutes)} · Earned {formatMoney(item.earned_amount)}</p>}<p className="mt-1 text-xs font-bold text-obsidian">Net amount {formatMoney(dailyNet)} · Pieces {item.pieces_done || 0}</p></div>
                      </div>
                      <div className="mt-3 flex justify-end gap-4 text-sm"><button type="button" className="font-semibold text-cobalt" onClick={() => editAttendance(item)}>Edit</button><button type="button" className="font-semibold text-red-600" onClick={() => deleteAttendance(item)}>Delete</button></div>
                    </article>
                  })}
                  {!attendanceRows.length && <p className="rounded-card border border-slate-200 bg-white p-6 text-sm text-slate-500">No attendance for this date/period.</p>}
                </div>

                <div className="hidden overflow-hidden rounded-card border border-slate-200 bg-white shadow-card md:block">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Photo</th><th className="p-4">Date / Worker</th><th className="p-4">In / Out</th><th className="p-4">Status</th><th className="p-4">Late</th><th className="p-4">Overtime</th><th className="p-4">Actions</th></tr></thead>
                      <tbody>{attendanceRows.map((item) => {
                        const worker = workers.find((entry) => entry.id === item.worker_id)
                        const lateMinutes = calculateLateMinutes(item.check_in_time, item.att_date, shop.shift_start, Number(shop.late_allowance_minutes ?? 30))
                        const dailyNet = getAttendanceNet(item, worker)
                        return <tr className="border-t border-slate-100" key={item.id}>
                          <td className="p-3"><div className="flex gap-1">{item.selfie_path && selfieUrls[item.selfie_path] && <img src={selfieUrls[item.selfie_path]} alt={`${worker?.name || 'Worker'} clock-in`} title="Clock-in photo" className="h-10 w-10 rounded-control object-cover" />}{item.selfie_out_path && selfieUrls[item.selfie_out_path] && <img src={selfieUrls[item.selfie_out_path]} alt={`${worker?.name || 'Worker'} clock-out`} title="Clock-out photo" className="h-10 w-10 rounded-control object-cover" />}{!item.selfie_path && <span className="text-xs text-slate-400">—</span>}</div></td>
                          <td className="p-4"><p className="font-semibold">{worker?.name || 'Worker'}</p><p className="text-xs text-slate-500">{item.att_date}</p></td>
                          <td className="p-4 tabular-nums">{formatTime(item.check_in_time)} / {formatTime(item.check_out_time)}</td>
                          <td className="p-4 capitalize">{item.status}{item.auto_clock_out && <AutoClockOutBadge />}<p className="text-xs text-slate-500">{formatMoney(dailyNet)} net</p><p className="text-xs text-slate-500">Worked {formatDuration(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))}</p>{item.early_leave_minutes > 0 && <p className="text-xs text-amber-700">Early {formatDuration(item.early_leave_minutes)} · {formatMoney(item.earned_amount)}</p>}</td><td className="p-4">{formatDuration(lateMinutes)}</td><td className="p-4">{formatDuration(item.auto_clock_out ? 0 : item.overtime_minutes)} · {formatMoney(item.auto_clock_out ? 0 : item.overtime_amt)}</td>
                          <td className="p-4"><div className="flex gap-3"><button type="button" className="font-semibold text-cobalt" onClick={() => editAttendance(item)}>Edit</button><button type="button" className="font-semibold text-red-600" onClick={() => deleteAttendance(item)}>Delete</button></div></td>
                        </tr>
                      })}</tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'advances' && (
              <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
                <form className="h-fit rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveAdvance}>
                  <h2 className="font-heading text-lg font-bold text-obsidian">Record Advance</h2>
                  <label className="field-label mt-4">Worker<select className="field-input" value={advanceForm.workerId} onChange={(event) => setAdvanceForm({ ...advanceForm, workerId: event.target.value })} required><option value="">Select worker</option>{workers.map((worker) => <option value={worker.id} key={worker.id}>{worker.name}</option>)}</select></label>
                  <label className="field-label mt-4">Date<input className="field-input" type="date" value={advanceForm.date} onChange={(event) => setAdvanceForm({ ...advanceForm, date: event.target.value })} required /></label>
                  <label className="field-label mt-4">Amount<input className="field-input" type="number" min="0" step="0.01" value={advanceForm.amount} onChange={(event) => setAdvanceForm({ ...advanceForm, amount: event.target.value })} required /></label>
                  <label className="field-label mt-4">Note<input className="field-input" value={advanceForm.note} onChange={(event) => setAdvanceForm({ ...advanceForm, note: event.target.value })} /></label>
                  <button type="submit" className="btn-primary mt-4 w-full">Save Advance</button>
                </form>
                <div className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-card">
                  {advances.map((advance) => {
                    const worker = workers.find((entry) => entry.id === advance.worker_id)
                    return <div className="flex items-center justify-between border-b border-slate-100 p-4 text-sm" key={advance.id}><div><p className="font-semibold text-obsidian">{worker?.name || 'Worker'}</p><p className="text-slate-500">{advance.adv_date} · {advance.note || 'Advance'}</p></div><div className="text-right"><p className="font-bold">{formatMoney(advance.amount)}</p>{worker?.mobile && <a className="text-xs font-semibold text-emerald-700" target="_blank" rel="noreferrer" href={`https://wa.me/91${worker.mobile}?text=${encodeURIComponent(`Advance: ${formatMoney(advance.amount)} on ${advance.adv_date}`)}`}>WhatsApp</a>}</div></div>
                  })}
                </div>
              </div>
            )}

            {tab === 'holidays' && (
              <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="font-heading text-lg font-bold text-obsidian">Indian holidays & Sundays</h2><p className="mt-1 text-sm text-slate-600">Toggle paid holidays or working days. Add local/regional festivals below.</p></div>
                  <button type="button" className="btn-secondary" onClick={prepareHolidays}>Prepare 365 Days</button>
                </div>
                <form className="mt-5 grid gap-3 rounded-control border border-slate-200 p-4 sm:grid-cols-4" onSubmit={addHoliday}>
                  <label className="field-label">Date<input className="field-input" type="date" value={holidayForm.date} onChange={(event) => setHolidayForm({ ...holidayForm, date: event.target.value })} required /></label>
                  <label className="field-label sm:col-span-2">Festival / Regional Holiday<input className="field-input" value={holidayForm.title} onChange={(event) => setHolidayForm({ ...holidayForm, title: event.target.value })} maxLength={100} required /></label>
                  <label className="mt-7 flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={holidayForm.isPaidHoliday} onChange={(event) => setHolidayForm({ ...holidayForm, isPaidHoliday: event.target.checked })} /> Paid holiday</label>
                  <button type="submit" className="btn-primary sm:col-span-4">Add Holiday</button>
                </form>
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {holidays.map((holiday) => (
                    <button type="button" key={holiday.id} onClick={() => toggleHoliday(holiday)} className={`flex min-h-16 items-center justify-between rounded-control border p-3 text-left ${holiday.is_paid_holiday ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
                      <div><p className="font-semibold text-obsidian">{holiday.title}</p><p className="text-xs text-slate-500">{holiday.holiday_date}</p></div>
                      <span className={`text-xs font-bold ${holiday.is_paid_holiday ? 'text-emerald-700' : 'text-slate-500'}`}>{holiday.is_paid_holiday ? 'PAID ON' : 'WORKING'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'qr' && (
              <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
                <div className="space-y-5">
                  <form className="rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveQrCode}>
                    <h2 className="font-heading text-lg font-bold text-obsidian">{qrForm.id ? 'Update QR code' : 'Add QR code'}</h2>
                    <label className="field-label mt-4">Label<input className="field-input" value={qrForm.title} onChange={(event) => setQrForm({ ...qrForm, title: event.target.value })} maxLength={100} placeholder="Payment, entry, information…" required /></label>
                    <label className="field-label mt-4">Link or text<textarea className="field-input min-h-28 py-3" value={qrForm.content} onChange={(event) => setQrForm({ ...qrForm, content: event.target.value })} maxLength={2000} placeholder="https://… or any text" required /></label>
                    <button type="submit" className="btn-primary mt-4 w-full">{qrForm.id ? 'Save changes' : 'Create QR code'}</button>
                    {qrForm.id && <button type="button" className="mt-3 min-h-10 w-full text-sm font-semibold text-slate-500" onClick={() => setQrForm({ id: null, title: '', content: '' })}>Cancel edit</button>}
                  </form>
                  <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card">
                    <h3 className="font-bold text-obsidian">Saved QR codes</h3>
                    <div className="mt-3 divide-y divide-slate-100">
                      {qrCodes.map((qr) => <div className="flex items-center justify-between gap-3 py-3" key={qr.id}>
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelectedQr(qr)}><span className="block truncate text-sm font-semibold text-obsidian">{qr.title}</span><span className="block truncate text-xs text-slate-500">{qr.content}</span></button>
                        <div className="flex gap-2"><button type="button" className="text-xs font-bold text-cobalt" onClick={() => { setQrForm({ id: qr.id, title: qr.title, content: qr.content }); setSelectedQr(qr) }}>Edit</button><button type="button" className="text-xs font-bold text-red-600" onClick={() => deleteQrCode(qr)}>Delete</button></div>
                      </div>)}
                      {!qrCodes.length && <p className="py-3 text-sm text-slate-500">No QR codes added yet.</p>}
                    </div>
                  </div>
                </div>
                <div className="flex min-h-80 flex-col items-center justify-center rounded-card border border-slate-200 bg-white p-6 text-center shadow-card">
                  {selectedQr && qrImage ? <>
                    <p className="font-heading text-xl font-bold text-obsidian">{selectedQr.title}</p>
                    <img src={qrImage} alt={`QR code for ${selectedQr.title}`} className="mt-4 h-64 w-64 max-w-full rounded-control border border-slate-100 p-2" />
                    <p className="mt-3 max-w-lg break-all text-sm text-slate-500">{selectedQr.content}</p>
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                      <a className="btn-primary" href={qrImage} download={`tallygo-${selectedQr.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`}><Icon name="download" /> Download QR</a>
                      <button type="button" className="btn-secondary" onClick={shareQrCode}>Share QR</button>
                    </div>
                  </> : <div><span className="mx-auto grid h-14 w-14 place-items-center rounded-control bg-slate-100 text-slate-400"><Icon name="qr" size={26} /></span><p className="mt-4 font-semibold text-obsidian">Select a QR code to preview</p><p className="mt-1 text-sm text-slate-500">Download a clear image for your counter or entrance.</p></div>}
                </div>
              </div>
            )}

            {tab === 'profile' && (
              <form className="max-w-2xl rounded-card border border-slate-200 bg-white p-5 shadow-card" onSubmit={saveOwnerProfile}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Account details</p>
                <h2 className="mt-1 font-heading text-xl font-bold text-obsidian">Owner profile</h2>
                <label className="field-label mt-5">Your name<input className="field-input" value={profileForm.name} onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })} maxLength={120} required /></label>
                <label className="field-label mt-4">Login email<input className="field-input" type="email" value={profileForm.email} onChange={(event) => setProfileForm({ ...profileForm, email: event.target.value })} required /></label>
                <p className="mt-3 text-sm text-slate-500">Changing your email may require confirmation from Supabase Auth.</p>
                <button type="submit" className="btn-primary mt-5">Save profile</button>
              </form>
            )}

            {tab === 'payroll' && (
              <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="font-heading text-lg font-bold text-obsidian">Monthly payroll</h2><p className="mt-1 text-sm text-slate-600">Salary: {shop.salary_basis === 'actual' ? 'Actual month days' : 'Fixed 30 days'} · {Number(shop.shift_hours || 8)} shift hours</p><p className="mt-1 text-xs text-slate-500">OT / minute = monthly salary ÷ salary divisor ÷ shift hours ÷ 60. Grace: {Number(shop.overtime_grace_minutes ?? 30)} minutes; after grace is exceeded, all extra minutes are counted.</p></div>
                  <button type="button" className="btn-primary" onClick={downloadPayrollCsv}><Icon name="download" /> Download CSV</button>
                </div>
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Worker</th><th className="p-4">Present</th><th className="p-4">Holidays</th><th className="p-4">Late</th><th className="p-4">Worked</th><th className="p-4">Early leave</th><th className="p-4">Earnings</th><th className="p-4">Pieces</th><th className="p-4">OT / pay</th><th className="p-4">₹ / min</th><th className="p-4">Advances</th><th className="p-4">Net</th><th className="p-4">Share</th></tr></thead>
                    <tbody>{payrollRows.map((row) => (
                      <tr className="border-t border-slate-100" key={row.worker.id}>
                        <td className="p-4 font-semibold">{row.worker.name}</td><td className="p-4">{row.presentDays}</td><td className="p-4">{row.paidHolidays}</td><td className="p-4">{formatDuration(row.lateMinutes)}</td><td className="p-4">{formatDuration(row.workedMinutes)}</td><td className="p-4">{formatDuration(row.earlyLeaveMinutes)}</td><td className="p-4">{formatMoney(row.presentEarnings)}{row.autoClockOutCount > 0 && <p className="text-xs text-amber-800">{row.autoClockOutCount} missed out</p>}</td><td className="p-4">{row.workerPieces}</td><td className="p-4">{formatDuration(row.overtimeMinutes)} · {formatMoney(row.overtime)}</td><td className="p-4">{formatMoney(row.perMinute)}</td><td className="p-4">{formatMoney(row.totalAdvances)}</td><td className="p-4 font-bold">{formatMoney(row.net)}</td>
                        <td className="p-4"><a className="font-semibold text-emerald-700" target="_blank" rel="noreferrer" href={`https://wa.me/91${row.worker.mobile}?text=${encodeURIComponent(`TallyGo salary slip: ${formatMoney(row.net)} for ${monthLabel}`)}`}>WhatsApp</a></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </section>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur lg:hidden" aria-label="Mobile navigation">
        {tabs.filter(([id]) => ['dashboard', 'attendance', 'workers'].includes(id)).map(([id, label, icon]) => (
          <button type="button" key={id} onClick={() => setTab(id)} className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${tab === id ? 'text-cobalt' : 'text-slate-500'}`}>
            <Icon name={icon} size={19} />{label}
          </button>
        ))}
        <button type="button" onClick={() => setMoreOpen(true)} className="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-slate-500">
          <span className="text-xl leading-none" aria-hidden="true">···</span>More
        </button>
      </nav>
    </main>
  )
}
