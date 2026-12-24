export function calculatePerDayRate(monthlySalary, basis, year, month) {
  const divisor =
    basis === 'fixed30'
      ? 30
      : new Date(year, month, 0).getDate()
  return divisor > 0 ? Number(monthlySalary) / divisor : 0
}

export function calculatePerMinuteRate(monthlySalary, basis, year, month, shiftHours) {
  const hours = Number(shiftHours)
  return hours > 0
    ? calculatePerDayRate(monthlySalary, basis, year, month) / hours / 60
    : 0
}

export function formatDuration(totalMinutes) {
  const minutes = Number(totalMinutes)
  const safeMinutes = Number.isFinite(minutes) ? Math.max(0, Math.floor(minutes)) : 0
  const hours = Math.floor(safeMinutes / 60)
  const remainder = safeMinutes % 60
  return `${hours}h ${remainder}m`
}

export function getShiftDurationHours(shiftStart, shiftEnd) {
  const toMinutes = (value) => {
    const match = String(value || '').slice(0, 5).match(/^(\d{2}):(\d{2})$/)
    if (!match) return null
    const hours = Number(match[1])
    const minutes = Number(match[2])
    return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null
  }
  const start = toMinutes(shiftStart)
  const end = toMinutes(shiftEnd)
  if (start === null || end === null) return null

  const spanMinutes = end > start ? end - start : end + 1440 - start
  return spanMinutes / 60
}

export function hasShiftHoursMismatch(shiftStart, shiftEnd, shiftHours) {
  const spanHours = getShiftDurationHours(shiftStart, shiftEnd)
  const configuredHours = Number(shiftHours)
  return spanHours !== null &&
    Number.isFinite(configuredHours) &&
    configuredHours > 0 &&
    Math.abs(spanHours - configuredHours) > 0.25
}

export function calculateWorkedMinutes(checkInTime, checkOutTime) {
  if (!checkInTime || !checkOutTime) return 0
  const start = new Date(checkInTime).getTime()
  const end = new Date(checkOutTime).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0
  return Math.max(0, Math.floor((end - start) / 60000))
}

export function calculateEarlyLeaveMinutes(checkOutTime, attDate, shiftStart, shiftEnd) {
  if (!checkOutTime || !attDate || !shiftStart || !shiftEnd) return 0
  const shiftStartAt = new Date(`${attDate}T${shiftStart.slice(0, 5)}:00+05:30`)
  const shiftEndAt = new Date(`${attDate}T${shiftEnd.slice(0, 5)}:00+05:30`)
  const checkOutAt = new Date(checkOutTime)
  if (![shiftStartAt, shiftEndAt, checkOutAt].every((date) => Number.isFinite(date.getTime()))) return 0
  if (shiftEndAt <= shiftStartAt) shiftEndAt.setTime(shiftEndAt.getTime() + 24 * 60 * 60 * 1000)
  return checkOutAt < shiftEndAt
    ? Math.max(0, Math.floor((shiftEndAt.getTime() - checkOutAt.getTime()) / 60000))
    : 0
}

export function calculateAttendanceEarnings({
  monthlySalary,
  salaryBasis,
  year,
  month,
  shiftHours,
  checkInTime,
  checkOutTime,
  attDate,
  shiftStart,
  shiftEnd,
}) {
  const perDayRate = calculatePerDayRate(monthlySalary, salaryBasis, year, month)
  const perMinuteRate = calculatePerMinuteRate(monthlySalary, salaryBasis, year, month, shiftHours)
  const workedMinutes = calculateWorkedMinutes(checkInTime, checkOutTime)
  const earlyLeaveMinutes = calculateEarlyLeaveMinutes(checkOutTime, attDate, shiftStart, shiftEnd)
  const shiftStartAt = new Date(`${attDate}T${String(shiftStart || '').slice(0, 5)}:00+05:30`)
  const shiftEndAt = new Date(`${attDate}T${String(shiftEnd || '').slice(0, 5)}:00+05:30`)
  const checkOutAt = new Date(checkOutTime)
  if (shiftEndAt <= shiftStartAt) shiftEndAt.setTime(shiftEndAt.getTime() + 24 * 60 * 60 * 1000)
  const isEarlyLeave = Boolean(checkOutTime) && Number.isFinite(checkOutAt.getTime()) && checkOutAt < shiftEndAt
  const earnedAmount = isEarlyLeave
    ? Math.round(workedMinutes * perMinuteRate * 100) / 100
    : Math.round(perDayRate * 100) / 100
  return { workedMinutes, earlyLeaveMinutes, earnedAmount }
}

function roundCurrency(amount) {
  return Math.round((Number(amount) + Number.EPSILON) * 100) / 100
}

function monthForDate(value) {
  return typeof value === 'string' ? value.slice(0, 7) : ''
}

function makeMonthlyLedger() {
  return {
    presentDays: 0,
    presentEarnings: 0,
    paidHolidays: 0,
    paidHolidayEarnings: 0,
    halfDays: 0,
    earlyGoingCount: 0,
    earlyLeaveMinutes: 0,
    earlyGoingImpact: 0,
    workedMinutes: 0,
    overtimeMinutes: 0,
    overtimeAmount: 0,
    workerPieces: 0,
    pieceEarnings: 0,
    advances: 0,
    payouts: 0,
  }
}

export function calculateWorkerSalaryLedger({
  worker,
  attendanceRecords = [],
  advances = [],
  payouts = [],
  holidays = [],
  salaryBasis,
  shiftStart,
  shiftEnd,
  shiftHours,
  year,
  month,
  asOfDate,
}) {
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const monthEnd = `${monthKey}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
  const cutoffDate = asOfDate && asOfDate < monthEnd ? asOfDate : monthEnd
  const monthly = new Map()
  const getMonth = (date) => {
    const key = monthForDate(date)
    if (!monthly.has(key)) monthly.set(key, makeMonthlyLedger())
    return monthly.get(key)
  }

  const workerAttendance = attendanceRecords.filter((record) => (
    record.worker_id === worker.id &&
    record.att_date <= cutoffDate
  ))
  const presentDates = new Set(
    workerAttendance.filter((record) => record.status === 'present').map((record) => record.att_date),
  )

  for (const record of workerAttendance) {
    const periodKey = monthForDate(record.att_date)
    const period = getMonth(record.att_date)
    const [recordYear, recordMonth] = periodKey ? periodKey.split('-').map(Number) : [year, month]
    const perDay = calculatePerDayRate(worker.monthly_salary, salaryBasis, recordYear, recordMonth)
    const workedMinutes = Number(record.worked_minutes ?? calculateWorkedMinutes(record.check_in_time, record.check_out_time))
    const earlyLeaveMinutes = Number(record.early_leave_minutes ?? calculateEarlyLeaveMinutes(
      record.check_out_time,
      record.att_date,
      shiftStart,
      shiftEnd,
    ))

    if (record.status === 'present') {
      const earnings = record.earned_amount == null
        ? calculateAttendanceEarnings({
          monthlySalary: worker.monthly_salary,
          salaryBasis,
          year: recordYear,
          month: recordMonth,
          shiftHours,
          checkInTime: record.check_in_time,
          checkOutTime: record.check_out_time,
          attDate: record.att_date,
          shiftStart,
          shiftEnd,
        }).earnedAmount
        : Number(record.earned_amount)
      period.presentDays += 1
      period.presentEarnings = roundCurrency(period.presentEarnings + earnings)
      period.workedMinutes += workedMinutes
      if (workedMinutes > 0 && workedMinutes <= Number(shiftHours) * 30) period.halfDays += 1
      if (earlyLeaveMinutes > 0) {
        period.earlyGoingCount += 1
        period.earlyLeaveMinutes += earlyLeaveMinutes
        period.earlyGoingImpact = roundCurrency(period.earlyGoingImpact + Math.max(0, perDay - earnings))
      }
    }

    if (record.status === 'present') {
      period.workerPieces += Number(record.pieces_done || 0)
      period.pieceEarnings = roundCurrency(
        period.pieceEarnings + Number(record.pieces_done || 0) * Number(worker.piece_rate || 0),
      )
      if (!record.auto_clock_out) {
        period.overtimeMinutes += Number(record.overtime_minutes || 0)
        period.overtimeAmount = roundCurrency(period.overtimeAmount + Number(record.overtime_amt || 0))
      }
    }
  }

  const workerStartDate = String(worker.created_at || '').slice(0, 10)
  for (const holiday of holidays) {
    const periodKey = monthForDate(holiday.holiday_date)
    if (
      holiday.holiday_date > cutoffDate ||
      (workerStartDate && holiday.holiday_date < workerStartDate) ||
      !holiday.is_paid_holiday ||
      presentDates.has(holiday.holiday_date)
    ) continue
    const period = getMonth(holiday.holiday_date)
    const [holidayYear, holidayMonth] = periodKey.split('-').map(Number)
    period.paidHolidays += 1
    period.paidHolidayEarnings = roundCurrency(
      period.paidHolidayEarnings + calculatePerDayRate(worker.monthly_salary, salaryBasis, holidayYear, holidayMonth),
    )
  }

  const advancesThroughMonth = advances.filter((advance) => (
    advance.worker_id === worker.id && advance.adv_date <= cutoffDate
  ))
  for (const advance of advancesThroughMonth) {
    const period = getMonth(advance.adv_date)
    period.advances = roundCurrency(period.advances + Number(advance.amount || 0))
  }

  const payoutsThroughMonth = payouts.filter((payout) => (
    payout.worker_id === worker.id && payout.payout_date <= cutoffDate
  ))
  for (const payout of payoutsThroughMonth) {
    const period = getMonth(payout.payout_date)
    period.payouts = roundCurrency(period.payouts + Number(payout.amount || 0))
  }

  const current = monthly.get(monthKey) || makeMonthlyLedger()
  let carryForward = 0
  let cumulativeEarnings = 0
  let cumulativeAdvances = 0
  let totalSalaryPaid = 0
  for (const [periodKey, period] of [...monthly.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const earned = roundCurrency(
      period.presentEarnings + period.paidHolidayEarnings + period.pieceEarnings + period.overtimeAmount,
    )
    cumulativeEarnings = roundCurrency(cumulativeEarnings + earned)
    cumulativeAdvances = roundCurrency(cumulativeAdvances + period.advances)
    totalSalaryPaid = roundCurrency(totalSalaryPaid + period.payouts)
    if (periodKey < monthKey) {
      carryForward = roundCurrency(carryForward + earned - period.advances - period.payouts)
    }
  }

  const earnedSalary = roundCurrency(current.presentEarnings + current.paidHolidayEarnings)
  const grossEarnings = roundCurrency(earnedSalary + current.pieceEarnings + current.overtimeAmount)
  const currentBalance = roundCurrency(
    carryForward + grossEarnings - current.advances - current.payouts,
  )
  const advancesInMonth = advancesThroughMonth
    .filter((advance) => monthForDate(advance.adv_date) === monthKey)
    .sort((left, right) => left.adv_date.localeCompare(right.adv_date))
  const payoutsInMonth = payoutsThroughMonth
    .filter((payout) => monthForDate(payout.payout_date) === monthKey)
    .sort((left, right) => left.payout_date.localeCompare(right.payout_date))
  const lastPayout = [...payoutsThroughMonth]
    .sort((left, right) => right.payout_date.localeCompare(left.payout_date))[0] || null

  return {
    monthKey,
    presentDays: current.presentDays,
    presentEarnings: current.presentEarnings,
    paidHolidays: current.paidHolidays,
    paidHolidayEarnings: current.paidHolidayEarnings,
    halfDays: current.halfDays,
    earlyGoingCount: current.earlyGoingCount,
    earlyLeaveMinutes: current.earlyLeaveMinutes,
    earlyGoingImpact: current.earlyGoingImpact,
    workedMinutes: current.workedMinutes,
    overtimeMinutes: current.overtimeMinutes,
    overtimeAmount: current.overtimeAmount,
    workerPieces: current.workerPieces,
    pieceEarnings: current.pieceEarnings,
    earnedSalary,
    grossEarnings,
    advances: current.advances,
    salaryPaid: current.payouts,
    carryForward,
    currentBalance,
    cumulativeEarnings,
    cumulativeAdvances,
    totalSalaryPaid,
    lastPayout,
    advancesInMonth,
    payoutsInMonth,
  }
}

export function calculateLateMinutes(checkInTime, attDate, shiftStart, allowanceMinutes = 30) {
  if (!checkInTime || !attDate || !shiftStart) return 0
  const shiftStartAt = new Date(`${attDate}T${shiftStart.slice(0, 5)}:00+05:30`)
  const checkInAt = new Date(checkInTime)
  if (!Number.isFinite(shiftStartAt.getTime()) || !Number.isFinite(checkInAt.getTime())) return 0
  const lateMinutes = Math.max(0, Math.floor((checkInAt.getTime() - shiftStartAt.getTime()) / 60000))
  return lateMinutes > Number(allowanceMinutes) ? lateMinutes : 0
}

export function calculateOvertimeMinutes(checkOutTime, attDate, shiftStart, shiftEnd, graceMinutes = 30) {
  if (!checkOutTime || !attDate || !shiftStart || !shiftEnd) return 0
  const shiftStartAt = new Date(`${attDate}T${shiftStart.slice(0, 5)}:00+05:30`)
  const shiftEndAt = new Date(`${attDate}T${shiftEnd.slice(0, 5)}:00+05:30`)
  const checkOutAt = new Date(checkOutTime)
  if (![shiftStartAt, shiftEndAt, checkOutAt].every((date) => Number.isFinite(date.getTime()))) return 0
  if (shiftEndAt <= shiftStartAt) shiftEndAt.setTime(shiftEndAt.getTime() + 24 * 60 * 60 * 1000)
  const extraMinutes = Math.max(0, Math.floor((checkOutAt.getTime() - shiftEndAt.getTime()) / 60000))
  return extraMinutes > Number(graceMinutes) ? extraMinutes : 0
}

export function calculateNetSalary({
  payableDays,
  perDayRate,
  pieces = 0,
  pieceRate = 0,
  earnedAmount = 0,
  overtimeAmount = 0,
  totalAdvances = 0,
}) {
  return (
    Number(payableDays) * Number(perDayRate) +
    Number(earnedAmount) +
    Number(pieces) * Number(pieceRate) +
    Number(overtimeAmount) -
    Number(totalAdvances)
  )
}
