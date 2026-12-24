const DAY_MS = 24 * 60 * 60 * 1000

function isWorkspaceCreatedThisWeek(shop, now) {
  const createdAt = new Date(shop.created_at).getTime()
  const recentCutoff = now.getTime() - 7 * DAY_MS
  return Number.isFinite(createdAt) && createdAt >= recentCutoff && createdAt <= now.getTime()
}

export function getWorkspaceMetrics(shops, now = new Date()) {
  return shops.reduce((metrics, shop) => {
    metrics.total += 1
    metrics[shop.plan_status] = (metrics[shop.plan_status] || 0) + 1
    metrics.workers += Number(shop.worker_count) || 0

    if (isWorkspaceCreatedThisWeek(shop, now)) metrics.newThisWeek += 1

    return metrics
  }, { total: 0, active: 0, trial: 0, suspended: 0, workers: 0, newThisWeek: 0 })
}

export function getWorkspaceMetricRows(shops, metric, now = new Date()) {
  if (metric === 'active' || metric === 'trial' || metric === 'suspended') {
    return shops.filter((shop) => shop.plan_status === metric)
  }
  if (metric === 'workers') {
    return shops.filter((shop) => (Number(shop.worker_count) || 0) > 0)
  }
  if (metric === 'newThisWeek') {
    return shops.filter((shop) => isWorkspaceCreatedThisWeek(shop, now))
  }
  return shops
}

export function filterWorkspaces(shops, query, status) {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  return shops.filter((shop) => {
    const workspaceStatus = status === 'pending_verification' ? shop.billing_status : shop.plan_status
    if (status !== 'all' && workspaceStatus !== status) return false
    if (!normalizedQuery) return true

    return [
      shop.shop_name,
      shop.business_type,
      shop.owner_id,
    ].some((value) => String(value || '').toLocaleLowerCase().includes(normalizedQuery))
  })
}

export function filterSuperAdminAuditEntries(entries, query, changeType) {
  const normalizedQuery = String(query || '').trim().toLocaleLowerCase()

  return entries.filter((entry) => {
    const details = entry.details || {}
    const statusChanged = details.old_status !== details.new_status
      && (details.old_status || details.new_status)
    const trialChanged = details.old_trial_ends_at !== details.new_trial_ends_at
      && (details.old_trial_ends_at || details.new_trial_ends_at)

    if (changeType === 'status' && !statusChanged) return false
    if (changeType === 'trial' && !trialChanged) return false
    if (!normalizedQuery) return true

    return [
      entry.shop_name,
      entry.actor_user_id,
      entry.action,
      details.old_status,
      details.new_status,
      details.old_trial_ends_at,
      details.new_trial_ends_at,
    ].some((value) => String(value || '').toLocaleLowerCase().includes(normalizedQuery))
  })
}
