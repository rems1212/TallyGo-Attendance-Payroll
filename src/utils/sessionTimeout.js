export const IDLE_TIMEOUT_MS = 60 * 60 * 1000
export const LAST_ROLE_KEY = 'tallygo_last_role'
export const WORKER_ACTIVITY_KEY = 'tallygo_worker_last_activity'

export function getOwnerActivityKey(userId) {
  return `tallygo_owner_last_activity_${userId}`
}

export function isIdleSessionExpired(lastActivity, now = Date.now()) {
  return Number.isFinite(lastActivity) &&
    lastActivity > 0 &&
    now - lastActivity >= IDLE_TIMEOUT_MS
}
