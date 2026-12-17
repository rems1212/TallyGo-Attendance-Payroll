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
  const isEarlyLeave = Number.isFinite(checkOutAt.getTime()) && checkOutAt < shiftEndAt
  const earnedAmount = isEarlyLeave
    ? Math.round(workedMinutes * perMinuteRate * 100) / 100
    : Math.round(perDayRate * 100) / 100
  return { workedMinutes, earlyLeaveMinutes, earnedAmount }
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
