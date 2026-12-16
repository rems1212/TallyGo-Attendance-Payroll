import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/ui/Icon'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { calculateNetSalary, calculatePerDayRate } from '../../utils/payroll'
import { getIndiaDate } from '../../utils/date'

const workerColumns = 'id,shop_id,name,mobile,monthly_salary,per_day_rate,piece_rate,is_active,created_at,updated_at'

const tabs = [
  ['shop', 'Shop', 'store'],
  ['workers', 'Workers', 'users'],
  ['attendance', 'Attendance', 'camera'],
  ['advances', 'Advances', 'wallet'],
  ['holidays', 'Holidays', 'calendar'],
  ['payroll', 'Payroll', 'download'],
]

function formatMoney(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

function isMobileDevice() {
  if (navigator.userAgentData?.mobile) return true
  if (/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)) return true
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

export default function OwnerDashboard() {
  const { ownerShop, logoutOwner, refreshAccount } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState('shop')
  const [shop, setShop] = useState(ownerShop || {})
  const [currentDate] = useState(() => new Date())
  const [workers, setWorkers] = useState([])
  const [attendance, setAttendance] = useState([])
  const [advances, setAdvances] = useState([])
  const [holidays, setHolidays] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)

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

  useEffect(() => {
    let active = true
    async function load() {
      if (!isSupabaseConfigured || !ownerShop?.id) {
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        const today = getIndiaDate()
        const monthStart = today.slice(0, 7) + '-01'
        const [shopResult, workersResult, attendanceResult, advancesResult, holidaysResult] =
          await Promise.all([
            supabase.from('shops').select('*').eq('id', ownerShop.id).single(),
            supabase.from('workers').select(workerColumns).eq('shop_id', ownerShop.id).order('name'),
            supabase.from('attendance').select('*').eq('shop_id', ownerShop.id).gte('att_date', monthStart).lte('att_date', today).order('att_date', { ascending: false }),
            supabase.from('advances').select('*').eq('shop_id', ownerShop.id).gte('adv_date', monthStart).lte('adv_date', today).order('adv_date', { ascending: false }),
            supabase.from('shop_holidays').select('*').eq('shop_id', ownerShop.id).gte('holiday_date', monthStart).order('holiday_date'),
          ])
        const failed = [shopResult.error, workersResult.error, attendanceResult.error, advancesResult.error, holidaysResult.error].find(Boolean)
        if (failed) throw failed
        if (!active) return
        setShop(shopResult.data)
        localStorage.setItem('tallygo_shop_name', shopResult.data.shop_name)
        setWorkers(workersResult.data || [])
        setAttendance(attendanceResult.data || [])
        setAdvances(advancesResult.data || [])
        setHolidays(holidaysResult.data || [])
      } catch (caughtError) {
        if (active) setError(caughtError?.message || 'Unable to load the workspace.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [ownerShop?.id])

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

  async function updateAttendance(id, field, value) {
    setError('')
    try {
      const { error: updateError } = await supabase
        .from('attendance')
        .update({ [field]: Number(value) })
        .eq('id', id)
      if (updateError) throw updateError
      setAttendance((current) => current.map((item) => (
        item.id === id ? { ...item, [field]: Number(value) } : item
      )))
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to update attendance.')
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
    const year = currentDate.getFullYear()
    const month = currentDate.getMonth() + 1
    return workers.map((worker) => {
      const presentDays = attendance.filter((item) => item.worker_id === worker.id && item.status === 'present').length
      const paidHolidays = holidays.filter((item) => item.is_paid_holiday).length
      const workerPieces = attendance
        .filter((item) => item.worker_id === worker.id)
        .reduce((sum, item) => sum + Number(item.pieces_done || 0), 0)
      const overtime = attendance
        .filter((item) => item.worker_id === worker.id)
        .reduce((sum, item) => sum + Number(item.overtime_amt || 0), 0)
      const totalAdvances = advances
        .filter((item) => item.worker_id === worker.id)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0)
      const perDay = calculatePerDayRate(worker.monthly_salary, shop.salary_basis, year, month)
      const net = calculateNetSalary({
        payableDays: presentDays + paidHolidays,
        perDayRate: perDay,
        pieces: workerPieces,
        pieceRate: worker.piece_rate,
        overtimeAmount: overtime,
        totalAdvances,
      })
      return { worker, presentDays, paidHolidays, workerPieces, overtime, totalAdvances, perDay, net }
    })
  }, [workers, attendance, holidays, advances, shop.salary_basis, currentDate])

  function downloadPayrollCsv() {
    const header = ['Worker', 'Mobile', 'Present Days', 'Paid Holidays', 'Per Day', 'Pieces', 'Overtime', 'Advances', 'Net Salary']
    const rows = payrollRows.map(({ worker, presentDays, paidHolidays, perDay, workerPieces, overtime, totalAdvances, net }) => [
      worker.name, worker.mobile, presentDays, paidHolidays, perDay.toFixed(2), workerPieces, overtime.toFixed(2), totalAdvances.toFixed(2), net.toFixed(2),
    ])
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `tallygo-payroll-${new Date().toISOString().slice(0, 7)}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const perDayPreview = calculatePerDayRate(
    Number(workerForm.monthlySalary || 0),
    shop.salary_basis,
    currentDate.getFullYear(),
    currentDate.getMonth() + 1,
  )

  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-control bg-obsidian text-white"><Icon name="store" /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{shop.business_type || 'Owner'} workspace</p>
              <h1 className="truncate font-heading text-lg font-bold text-obsidian">{shop.shop_name || 'Your Workspace'}</h1>
            </div>
          </div>
          <button type="button" className="btn-secondary shrink-0 px-4" onClick={logout}>Logout</button>
        </div>
      </header>

      <div className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-7xl overflow-x-auto px-2" aria-label="Owner sections">
          {tabs.map(([id, label, icon]) => (
            <button
              type="button"
              key={id}
              onClick={() => setTab(id)}
              className={`flex min-h-14 items-center gap-2 px-4 text-sm font-semibold ${tab === id ? 'border-b-2 border-cobalt text-cobalt' : 'text-slate-600'}`}
            >
              <Icon name={icon} size={17} /> {label}
            </button>
          ))}
        </nav>
      </div>

      <section className="mx-auto max-w-7xl p-4 sm:p-6">
        {error && <p role="alert" className="mb-4 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-control border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
        {loading ? (
          <p className="rounded-card border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading workspace...</p>
        ) : (
          <>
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
                  <input className="field-input" type="time" value={shop.shift_start || ''} onChange={(event) => setShop({ ...shop, shift_start: event.target.value })} />
                </label>
                <label className="field-label">Shift End
                  <input className="field-input" type="time" value={shop.shift_end || ''} onChange={(event) => setShop({ ...shop, shift_end: event.target.value })} />
                </label>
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
                  <p className="mt-4 rounded-control bg-slate-50 p-3 text-sm text-slate-600">Live per-day preview: <strong className="text-obsidian">{formatMoney(perDayPreview)}</strong></p>
                  <button type="submit" className="btn-primary mt-4 w-full">Save Worker</button>
                </form>
                <div className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-card">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Worker</th><th className="p-4">Mobile</th><th className="p-4">Salary</th><th className="p-4">Status</th><th className="p-4">Action</th></tr></thead>
                      <tbody>{workers.map((worker) => (
                        <tr className="border-t border-slate-100" key={worker.id}>
                          <td className="p-4 font-semibold">{worker.name}</td><td className="p-4 tabular-nums">{worker.mobile}</td><td className="p-4 tabular-nums">{formatMoney(worker.monthly_salary)}</td>
                          <td className="p-4"><span className={`rounded-full px-2 py-1 text-xs ${worker.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{worker.is_active ? 'Active' : 'Inactive'}</span></td>
                          <td className="p-4"><button type="button" className="font-semibold text-cobalt" onClick={() => editWorker(worker)}>Edit</button></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'attendance' && (
              <div className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-card">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Date</th><th className="p-4">Worker</th><th className="p-4">Status</th><th className="p-4">Pieces</th><th className="p-4">Overtime</th><th className="p-4">Distance</th></tr></thead>
                    <tbody>{attendance.map((item) => {
                      const worker = workers.find((entry) => entry.id === item.worker_id)
                      return (
                        <tr className="border-t border-slate-100" key={item.id}>
                          <td className="p-4">{item.att_date}</td><td className="p-4 font-semibold">{worker?.name || 'Worker'}</td><td className="p-4">{item.status}</td>
                          <td className="p-4"><input className="w-20 rounded-control border border-slate-300 px-2 py-1" type="number" min="0" defaultValue={item.pieces_done} onBlur={(event) => updateAttendance(item.id, 'pieces_done', event.target.value)} /></td>
                          <td className="p-4"><input className="w-24 rounded-control border border-slate-300 px-2 py-1" type="number" min="0" step="0.01" defaultValue={item.overtime_amt} onBlur={(event) => updateAttendance(item.id, 'overtime_amt', event.target.value)} /></td>
                          <td className="p-4 tabular-nums">{item.distance_meters == null ? 'Anywhere' : `${Math.round(item.distance_meters)} m`}</td>
                        </tr>
                      )
                    })}</tbody>
                  </table>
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

            {tab === 'payroll' && (
              <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="font-heading text-lg font-bold text-obsidian">Monthly payroll</h2><p className="mt-1 text-sm text-slate-600">Salary basis: {shop.salary_basis === 'actual' ? 'Actual Month Days' : 'Fixed 30 Days'}</p></div>
                  <button type="button" className="btn-primary" onClick={downloadPayrollCsv}><Icon name="download" /> Download CSV</button>
                </div>
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-4">Worker</th><th className="p-4">Present</th><th className="p-4">Holidays</th><th className="p-4">Pieces</th><th className="p-4">Overtime</th><th className="p-4">Advances</th><th className="p-4">Net</th><th className="p-4">Share</th></tr></thead>
                    <tbody>{payrollRows.map((row) => (
                      <tr className="border-t border-slate-100" key={row.worker.id}>
                        <td className="p-4 font-semibold">{row.worker.name}</td><td className="p-4">{row.presentDays}</td><td className="p-4">{row.paidHolidays}</td><td className="p-4">{row.workerPieces}</td><td className="p-4">{formatMoney(row.overtime)}</td><td className="p-4">{formatMoney(row.totalAdvances)}</td><td className="p-4 font-bold">{formatMoney(row.net)}</td>
                        <td className="p-4"><a className="font-semibold text-emerald-700" target="_blank" rel="noreferrer" href={`https://wa.me/91${row.worker.mobile}?text=${encodeURIComponent(`TallyGo salary slip: ${formatMoney(row.net)} for ${new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' })}`)}`}>WhatsApp</a></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  )
}
