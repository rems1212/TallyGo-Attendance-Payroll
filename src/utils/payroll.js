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
  overtimeAmount = 0,
  totalAdvances = 0,
}) {
  return (
    Number(payableDays) * Number(perDayRate) +
    Number(pieces) * Number(pieceRate) +
    Number(overtimeAmount) -
    Number(totalAdvances)
  )
}
