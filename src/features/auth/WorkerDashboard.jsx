import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { syncOfflineAttendance } from '../../utils/syncOfflineQueue'
import { calculateWorkedMinutes, formatDuration } from '../../utils/payroll'

export default function WorkerDashboard({
  worker,
  attendance_records = [],
  advance_records = [],
  holiday_records = [],
  today_attendance = null,
}) {
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const presentCount = attendance_records.filter((item) => item.status === 'present').length
  const paidHolidayCount = holiday_records.filter((item) => item.is_paid_holiday).length
  const totalPieces = attendance_records.reduce((sum, item) => sum + Number(item.pieces_done || 0), 0)
  const pieceEarnings = totalPieces * Number(worker.piece_rate || 0)
  const overtimeMinutes = attendance_records.reduce((sum, item) => (
    sum + (item.auto_clock_out ? 0 : Number(item.overtime_minutes || 0))
  ), 0)
  const workedMinutes = attendance_records.reduce((sum, item) => (
    sum + Number(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))
  ), 0)
  const earlyLeaveMinutes = attendance_records.reduce((sum, item) => sum + Number(item.early_leave_minutes || 0), 0)
  const autoClockOutCount = attendance_records.filter((item) => item.auto_clock_out).length
  const earlyLeaveEarnings = attendance_records
    .filter((item) => (
      item.status === 'present' &&
      item.earned_amount != null &&
      Number(item.earned_amount) < Math.round(Number(worker.per_day_rate || 0) * 100) / 100
    ))
    .reduce((sum, item) => sum + Number(item.earned_amount || 0), 0)
  const overtime = attendance_records.reduce((sum, item) => sum + Number(item.overtime_amt || 0), 0)
  const advances = advance_records.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const presentEarnings = attendance_records
    .filter((item) => item.status === 'present')
    .reduce((sum, item) => sum + Number(item.earned_amount ?? worker.per_day_rate ?? 0), 0)
  const earnedPay = presentEarnings + paidHolidayCount * Number(worker.per_day_rate || 0) + pieceEarnings + overtime
  const netBalance = earnedPay - advances

  useEffect(() => {
    let active = true
    async function sync() {
      try {
        const result = await syncOfflineAttendance(worker.worker_id)
        if (active && result.synced) setSyncNotice('Offline attendance synced successfully.')
      } catch (caughtError) {
        if (active) setSyncNotice(caughtError?.message || 'Offline attendance could not be synced yet.')
      }
    }
    void sync()
    window.addEventListener('online', sync)
    return () => {
      active = false
      window.removeEventListener('online', sync)
    }
  }, [worker.worker_id])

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
    } catch (error) {
      warning = error?.message || 'The server session could not be revoked.'
    } finally {
      sessionStorage.removeItem('tallygo_worker_token')
      setSubmitting(false)
      navigate('/staff/login', {
        replace: true,
        state: warning ? { logoutWarning: warning } : undefined,
      })
    }
  }

  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Worker portal</p>
            <h1 className="font-heading text-lg font-bold text-obsidian">{worker.shop_name}</h1>
          </div>
          <button
            type="button"
            className="btn-secondary min-h-11 px-4"
            onClick={logout}
            disabled={submitting}
          >
            {submitting ? 'Logging out...' : 'Logout'}
          </button>
        </div>
      </header>
      <section className="mx-auto max-w-3xl p-4 sm:p-8">
        {syncNotice && (
          <p role="status" className="mb-4 rounded-control border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">
            {syncNotice}
          </p>
        )}
        <div className="rounded-card border border-slate-200 bg-white p-6 shadow-card">
          <h2 className="font-heading text-lg font-bold text-obsidian">Welcome, {worker.worker_name}</h2>
          {today_attendance && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="text-sm font-bold text-obsidian">
                  {today_attendance.check_out_time ? 'Shift complete' : 'You are clocked in'}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  In {formatTime(today_attendance.check_in_time)}
                  {today_attendance.check_out_time && ` · Out ${formatTime(today_attendance.check_out_time)}`}
                </p>
                {today_attendance.check_out_time && (
                  <p className="mt-1 text-xs font-medium text-slate-700">
                    Worked {formatDuration(today_attendance.worked_minutes ?? calculateWorkedMinutes(today_attendance.check_in_time, today_attendance.check_out_time))}
                    {today_attendance.early_leave_minutes > 0 && ` · Earned ${formatMoney(today_attendance.earned_amount)}`}
                  </p>
                )}
                {today_attendance.auto_clock_out && <AutoClockOutBadge />}
              </div>
              {!today_attendance.check_out_time && (
                <button type="button" className="btn-primary min-h-11 px-4" onClick={() => navigate('/staff/camera')}>
                  Clock Out with Photo
                </button>
              )}
            </div>
          )}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Metric label="Present days" value={presentCount} />
            <Metric label="Paid holidays" value={paidHolidayCount} />
            <Metric label="Pieces" value={totalPieces} />
            <Metric label="Worked duration" value={formatDuration(workedMinutes)} />
            <Metric label="Early-leave duration" value={formatDuration(earlyLeaveMinutes)} />
            <Metric label="Early-leave earnings" value={formatMoney(earlyLeaveEarnings)} />
            <Metric label="Missed clock-outs" value={autoClockOutCount} />
            <Metric label="Overtime duration" value={formatDuration(overtimeMinutes)} />
            <Metric label="Overtime pay" value={formatMoney(overtime)} />
            <Metric label="Earned pay" value={formatMoney(earnedPay)} />
            <Metric label="Advances" value={formatMoney(advances)} />
            <Metric label="Net balance" value={formatMoney(netBalance)} />
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <HistoryList
              title="Attendance history"
              items={attendance_records.map((item) => ({
                label: item.att_date,
                value: `${item.status} · ${formatDuration(item.worked_minutes ?? calculateWorkedMinutes(item.check_in_time, item.check_out_time))} · ${formatMoney(item.earned_amount ?? (item.status === 'present' ? worker.per_day_rate : 0))}`,
                autoClockOut: item.auto_clock_out,
              }))}
            />
            <HistoryList
              title="Advance history"
              items={advance_records.map((item) => ({
                label: item.adv_date,
                value: formatMoney(item.amount),
              }))}
            />
          </div>
        </div>
      </section>
    </main>
  )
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

function Metric({ label, value }) {
  return (
    <div className="rounded-control border border-slate-200 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-base font-bold text-obsidian">{value}</p>
    </div>
  )
}

function AutoClockOutBadge() {
  return <span className="mt-2 inline-flex max-w-full rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold leading-4 text-amber-900">Auto Clock-Out • Missed</span>
}

function HistoryList({ title, items }) {
  return (
    <div>
      <h3 className="text-sm font-bold text-obsidian">{title}</h3>
      <div className="mt-2 divide-y divide-slate-100 rounded-control border border-slate-200">
        {items.length === 0 ? (
          <p className="p-3 text-sm text-slate-500">No records this month.</p>
        ) : items.slice(0, 12).map((item, index) => (
          <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm" key={`${item.label}-${index}`}>
            <span className="text-slate-600">{item.label}</span>
            <span className="flex flex-col items-end gap-1 text-right">
              <span className="font-semibold text-obsidian">{item.value}</span>
              {item.autoClockOut && <AutoClockOutBadge />}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
