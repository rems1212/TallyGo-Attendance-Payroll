import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const refreshIntervalMs = 30000

export default function usePublicBillingOffers() {
  const [catalog, setCatalog] = useState(null)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const refresh = useCallback(() => setRefreshVersion((version) => version + 1), [])

  useEffect(() => {
    let active = true
    let inFlight = false

    async function loadOffers() {
      if (inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      try {
        const { data, error: loadError } = await supabase.rpc('get_public_billing_offers')
        if (loadError) throw loadError
        if (!data || !Array.isArray(data.plans)) {
          throw new Error('The server returned an invalid plan catalog.')
        }
        if (active) {
          setCatalog(data)
          setError('')
        }
      } catch (caughtError) {
        if (active) {
          setCatalog(null)
          setError(caughtError?.message || 'Plan prices and slot availability could not be refreshed.')
        }
      } finally {
        inFlight = false
      }
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'hidden') void loadOffers()
    }

    void loadOffers()
    const interval = window.setInterval(refreshWhenVisible, refreshIntervalMs)
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)

    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [refreshVersion])

  return { catalog, error, refresh }
}
