const QUEUE_KEY = 'tallygo-offline-attendance-queue'
export const OFFLINE_QUEUE_READ_ERROR_MESSAGE = 'Offline attendance storage could not be read. Pending check-ins could not be verified.'

export class OfflineQueueReadError extends Error {
  constructor() {
    super(OFFLINE_QUEUE_READ_ERROR_MESSAGE)
    this.name = 'OfflineQueueReadError'
  }
}

function isOfflineQueueItem(item) {
  return item !== null
    && typeof item === 'object'
    && !Array.isArray(item)
    && typeof item.id === 'string'
    && typeof item.worker_id === 'string'
    && typeof item.att_date === 'string'
    && Number.isFinite(item.latitude)
    && Number.isFinite(item.longitude)
    && typeof item.selfie === 'string'
    && Number.isFinite(item.pieces_done)
    && Number.isFinite(item.overtime_amt)
}

export function readOfflineQueue() {
  let serialized
  try {
    serialized = localStorage.getItem(QUEUE_KEY)
  } catch {
    throw new OfflineQueueReadError()
  }

  if (serialized === null) return []

  let queue
  try {
    queue = JSON.parse(serialized)
  } catch {
    throw new OfflineQueueReadError()
  }
  if (!Array.isArray(queue) || !queue.every(isOfflineQueueItem)) throw new OfflineQueueReadError()
  return queue
}

export function enqueueOffline(item) {
  const queue = readOfflineQueue()
  if (item.id && queue.some((entry) => entry.id === item.id)) return
  queue.push({ ...item, queuedAt: new Date().toISOString() })
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
}

export function clearOfflineQueue() {
  localStorage.removeItem(QUEUE_KEY)
}

export function removeOfflineQueueItem(id) {
  const queue = readOfflineQueue()
  localStorage.setItem(
    QUEUE_KEY,
    JSON.stringify(queue.filter((item) => item.id !== id)),
  )
}

export function makeOfflineAttendanceId(workerId, date) {
  return `${workerId}:${date}`
}
