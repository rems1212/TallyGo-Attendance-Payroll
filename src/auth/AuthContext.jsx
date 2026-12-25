import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { AuthContext } from './AuthContextDefinition'
import { useIdleTimeout } from './useIdleTimeout'
import { getOwnerActivityKey, LAST_ROLE_KEY } from '../utils/sessionTimeout'
import { getAuthRedirectUrl } from '../utils/authRedirect'
import { PASSWORD_RECOVERY_MODAL_KEY } from '../utils/authRecovery'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [ownerShop, setOwnerShop] = useState(null)
  const [accountType, setAccountType] = useState(null)
  const [authError, setAuthError] = useState('')
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const requestId = useRef(0)
  const mounted = useRef(false)

  const hydrateSession = useCallback(async (nextSession) => {
    const request = ++requestId.current
    const canUpdate = () => mounted.current && requestId.current === request

    if (canUpdate()) {
      setSession(nextSession)
      setOwnerShop(null)
      setAccountType(null)
      setAuthError('')
    }

    if (!nextSession) {
      if (canUpdate()) setLoading(false)
      return { role: null, shop: null }
    }

    if (!isSupabaseConfigured) {
      if (canUpdate()) {
        setAuthError('Supabase configuration is missing.')
        setLoading(false)
      }
      return { role: null, shop: null }
    }

    if (canUpdate()) setLoading(true)

    try {
      const { data: isAdmin, error: adminError } = await supabase.rpc('is_super_admin')
      if (adminError) throw adminError

      if (isAdmin) {
        if (canUpdate()) {
          localStorage.setItem(LAST_ROLE_KEY, 'super_admin')
          setAccountType('super_admin')
        }
        return { role: 'super_admin', shop: null }
      }

      const { data, error } = await supabase.rpc('ensure_owner_shop')
      if (error) throw error

      const shop = Array.isArray(data) ? data[0] || null : data
      if (!shop) throw new Error('No owner workspace is linked to this account.')

      if (canUpdate()) {
        localStorage.setItem(LAST_ROLE_KEY, 'owner')
        setAccountType('owner')
        setOwnerShop(shop)
      }
      return { role: 'owner', shop }
    } catch (error) {
      const message = error?.message || 'Unable to load the authenticated account.'
      if (canUpdate()) {
        setAuthError(message)
        setAccountType('unknown')
      }
      throw error
    } finally {
      if (canUpdate()) setLoading(false)
    }
  }, [])

  const expireIdleSession = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) console.error('Unable to clear the inactive owner session:', error.message)
    } catch (error) {
      console.error('Unable to clear the inactive owner session:', error?.message || 'Unknown error')
    } finally {
      await hydrateSession(null)
    }
  }, [hydrateSession])

  useIdleTimeout({
    active: Boolean(session?.user?.id),
    key: session?.user?.id ? getOwnerActivityKey(session.user.id) : '',
    storageType: 'local',
    onExpire: expireIdleSession,
  })

  useEffect(() => {
    mounted.current = true
    if (!isSupabaseConfigured) {
      return () => {
        mounted.current = false
      }
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        if (sessionStorage.getItem(PASSWORD_RECOVERY_MODAL_KEY) === 'true') {
          void hydrateSession(nextSession).catch((error) => {
            console.error('Unable to load the password recovery session:', error?.message || 'Unknown error')
          })
          return
        }
        if (window.location.pathname.includes('/TallyGo-Attendance-Payroll/')) {
          window.location.hash = '/reset-password'
        } else {
          window.history.replaceState({}, '', '/reset-password')
          window.location.reload()
        }
        return
      }
      if (event === 'SIGNED_IN' && nextSession?.user?.id) {
        localStorage.setItem(getOwnerActivityKey(nextSession.user.id), String(Date.now()))
      }
      void hydrateSession(nextSession).catch((error) => {
        console.error('Unable to hydrate the Supabase session:', error?.message || 'Unknown error')
      })
    })

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) throw error
        return hydrateSession(data.session)
      })
      .catch((error) => {
        if (!mounted.current) return
        setAuthError(error?.message || 'Unable to restore the owner session.')
        setLoading(false)
      })

    return () => {
      mounted.current = false
      requestId.current += 1
      listener.subscription.unsubscribe()
    }
  }, [hydrateSession])

  const loginOwner = useCallback(async (email, password) => {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.')
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })
    if (error) throw error

    let account
    try {
      account = await hydrateSession(data.session)
    } catch (hydrateError) {
      throw new Error(hydrateError?.message || 'Unable to load the owner workspace.')
    }

    if (account.role !== 'owner' || !account.shop) {
      await supabase.auth.signOut()
      throw new Error('This account has no owner workspace. Use the correct login.')
    }
    return account
  }, [hydrateSession])

  const signupOwner = useCallback(async ({ email, password, shopName, businessType, planTier }) => {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.')
    const normalizedShopName = shopName.trim()
    const normalizedEmail = email.trim().toLowerCase()
    const normalizedPlanTier = planTier || businessType
    if (normalizedPlanTier !== businessType) {
      throw new Error('The selected plan and business type must match.')
    }
    if (!normalizedShopName) throw new Error('Business name is required.')
    if (normalizedShopName.length > 120) throw new Error('Business name must be 120 characters or fewer.')
    if (normalizedShopName.length < 2) throw new Error('Business name must contain at least 2 characters.')

    const { data: isNameAvailable, error: nameCheckError } = await supabase.rpc('is_shop_name_available', {
      input_name: normalizedShopName,
    })
    if (!nameCheckError && isNameAvailable === false) {
      throw new Error('This business name is already registered. Please use a different business name.')
    }

    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: {
          shop_name: normalizedShopName,
          business_type: businessType,
          plan_tier: planTier || businessType,
          trial_choice: '10_day_free_trial',
        },
        emailRedirectTo: getAuthRedirectUrl({
          origin: window.location.origin,
          baseUrl: import.meta.env.BASE_URL,
          hostname: window.location.hostname,
          configuredUrl: import.meta.env.VITE_AUTH_REDIRECT_URL,
        }),
      },
    })
    if (error) {
      throw new Error(/duplicate|23505|business name|shop name|workspace/i.test(error.message || '')
        ? 'This business name is already registered. Please use a different business name.'
        : error.message)
    }
    if (!data.user) throw new Error('Account creation did not return a user.')
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('An account with this email already exists. Please log in instead.')
    }

    if (!data.session) {
      return { requiresConfirmation: true, shop: null }
    }

    const account = await hydrateSession(data.session)
    if (account.role !== 'owner' || !account.shop) {
      await supabase.auth.signOut()
      throw new Error('The owner workspace could not be created for this account.')
    }
    return { requiresConfirmation: false, shop: account.shop }
  }, [hydrateSession])

  const logoutOwner = useCallback(async () => {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.')
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    await hydrateSession(null)
  }, [hydrateSession])

  const value = useMemo(
    () => ({
      session,
      ownerShop,
      accountType,
      authError,
      loading,
      loginOwner,
      signupOwner,
      logoutOwner,
      refreshAccount: () => hydrateSession(session),
    }),
    [session, ownerShop, accountType, authError, loading, loginOwner, signupOwner, logoutOwner, hydrateSession],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
