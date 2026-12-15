export function calculatePerDayRate(monthlySalary, basis, year, month) {
  const divisor =
    basis === 'fixed30'
      ? 30
      : new Date(year, month, 0).getDate()
  return divisor > 0 ? Number(monthlySalary) / divisor : 0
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
