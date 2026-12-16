const QUEUE_KEY = 'tallygo-offline-attendance-queue'

export function readOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
  } catch {
    return []
  }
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
