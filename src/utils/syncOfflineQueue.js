import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { readOfflineQueue, removeOfflineQueueItem } from './offlineQueue'
import { getIndiaDate } from './date'

export async function syncOfflineAttendance(workerId) {
  if (!navigator.onLine || !isSupabaseConfigured) return { synced: 0 }

  const token = sessionStorage.getItem('tallygo_worker_token')
  if (!token) return { synced: 0 }

  let synced = 0
  let syncedToday = false
  const today = getIndiaDate()
  for (const item of readOfflineQueue()) {
    if (item.worker_id !== workerId) continue
    const { error } = await supabase.functions.invoke('worker-auth', {
      body: {
        action: 'attendance',
        att_date: item.att_date,
        latitude: item.latitude,
        longitude: item.longitude,
        selfie: item.selfie,
        pieces_done: item.pieces_done,
        overtime_amt: item.overtime_amt,
      },
      headers: { Authorization: `Bearer ${token}` },
    })
    if (error) throw error
    removeOfflineQueueItem(item.id)
    synced += 1
    if (item.att_date === today) syncedToday = true
  }
  return { synced, syncedToday }
}
