export function matchesAmountRange(amount, minimum, maximum) {
  const value = Number(amount)
  if (!Number.isFinite(value)) return false
  if (minimum !== '' && (!Number.isFinite(Number(minimum)) || value < Number(minimum))) return false
  if (maximum !== '' && (!Number.isFinite(Number(maximum)) || value > Number(maximum))) return false
  return true
}

export function paginateItems(items, page, pageSize = 10) {
  const safePageSize = Math.max(1, Math.floor(Number(pageSize) || 1))
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize))
  const safePage = Math.min(totalPages, Math.max(1, Math.floor(Number(page) || 1)))
  const start = (safePage - 1) * safePageSize
  return items.slice(start, start + safePageSize)
}
