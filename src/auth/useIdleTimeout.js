import { useEffect, useRef } from 'react'
import { isIdleSessionExpired } from '../utils/sessionTimeout'

const ACTIVITY_WRITE_INTERVAL_MS = 15 * 1000
const SESSION_CHECK_INTERVAL_MS = 30 * 1000

export function useIdleTimeout({ active, key, storageType, onExpire }) {
  const onExpireRef = useRef(onExpire)
  const expiredKeyRef = useRef(null)

  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (!active || !key) {
      expiredKeyRef.current = null
      return undefined
    }

    const storage = storageType === 'session' ? window.sessionStorage : window.localStorage
    let lastRecorded = Number(storage.getItem(key))

    if (!Number.isFinite(lastRecorded) || lastRecorded <= 0) {
      lastRecorded = Date.now()
      storage.setItem(key, String(lastRecorded))
    }

    const runExpire = () => {
      if (expiredKeyRef.current === key) return true
      expiredKeyRef.current = key
      storage.removeItem(key)
      try {
        Promise.resolve(onExpireRef.current()).catch((error) => {
          console.error('Unable to expire the inactive session:', error?.message || 'Unknown error')
        })
      } catch (error) {
        console.error('Unable to expire the inactive session:', error?.message || 'Unknown error')
      }
      return true
    }

    const expire = () => {
      if (expiredKeyRef.current === key) return true

      const lastActivity = Number(storage.getItem(key))
      return isIdleSessionExpired(lastActivity) ? runExpire() : false
    }

    if (expire()) return undefined

    const recordActivity = () => {
      if (document.visibilityState !== 'visible' || expire()) return
      const now = Date.now()
      const lastActivity = Number(storage.getItem(key)) || lastRecorded
      if (now - lastActivity >= ACTIVITY_WRITE_INTERVAL_MS) {
        storage.setItem(key, String(now))
        lastRecorded = now
      }
    }

    const checkOnVisibility = () => {
      if (document.visibilityState !== 'visible' || expire()) return
      lastRecorded = Date.now()
      storage.setItem(key, String(lastRecorded))
    }

    const checkWhileVisible = () => {
      if (document.visibilityState === 'visible') expire()
    }

    const handleStorage = (event) => {
      if (event.key !== key) return
      if (event.newValue === null) {
        runExpire()
        return
      }
      expire()
    }

    const interval = window.setInterval(checkWhileVisible, SESSION_CHECK_INTERVAL_MS)
    window.addEventListener('pointerdown', recordActivity, { passive: true })
    window.addEventListener('pointermove', recordActivity, { passive: true })
    window.addEventListener('keydown', recordActivity)
    window.addEventListener('touchstart', recordActivity, { passive: true })
    window.addEventListener('scroll', recordActivity, { passive: true })
    window.addEventListener('storage', handleStorage)
    document.addEventListener('visibilitychange', checkOnVisibility)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener('pointerdown', recordActivity)
      window.removeEventListener('pointermove', recordActivity)
      window.removeEventListener('keydown', recordActivity)
      window.removeEventListener('touchstart', recordActivity)
      window.removeEventListener('scroll', recordActivity)
      window.removeEventListener('storage', handleStorage)
      document.removeEventListener('visibilitychange', checkOnVisibility)
    }
  }, [active, key, storageType])
}
