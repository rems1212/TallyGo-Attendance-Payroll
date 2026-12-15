import { useEffect, useMemo, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { AuthContext } from './AuthContextDefinition'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [ownerShop, setOwnerShop] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return undefined
    }

    let mounted = true

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      if (data.session) loadOwnerShop(data.session.user.id)
      else setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession) loadOwnerShop(nextSession.user.id)
      else {
        setOwnerShop(null)
        setLoading(false)
      }
    })

    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  async function loadOwnerShop(ownerId) {
    const { data, error } = await supabase
      .from('shops')
      .select('id, shop_name, business_type, plan_status')
      .eq('owner_id', ownerId)
      .limit(1)
      .maybeSingle()

    if (!error && data) {
      setOwnerShop(data)
      setLoading(false)
      return
    }

    const { data: userData } = await supabase.auth.getUser()
    const metadata = userData?.user?.user_metadata || {}
    if (metadata.shop_name) {
      const { data: createdShop, error: createError } = await supabase
        .from('shops')
        .insert({
          owner_id: ownerId,
          shop_name: String(metadata.shop_name).trim(),
          business_type: metadata.business_type || 'shop',
        })
        .select('id, shop_name, business_type, plan_status')
        .single()
      if (!createError) setOwnerShop(createdShop)
    }
    setLoading(false)
  }

  async function loginOwner(email, password) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.')
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    setSession(data.session)
    await loadOwnerShop(data.user.id)
  }

  async function signupOwner({ email, password, shopName, businessType }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.')

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { shop_name: shopName, business_type: businessType } },
    })
    if (error) throw error
    if (!data.user) throw new Error('Account was created, but confirmation is required.')
    if (!data.session) {
      throw new Error('Account created. Confirm the email, then login.')
    }

    const { data: shop, error: shopError } = await supabase
      .from('shops')
      .insert({
        owner_id: data.user.id,
        shop_name: shopName,
        business_type: businessType,
      })
      .select('id, shop_name, business_type, plan_status')
      .single()

    if (shopError) throw shopError
    setOwnerShop(shop)
  }

  async function logoutOwner() {
    if (isSupabaseConfigured) await supabase.auth.signOut()
    setSession(null)
    setOwnerShop(null)
  }

  const value = useMemo(
    () => ({
      session,
      ownerShop,
      loading,
      loginOwner,
      signupOwner,
      logoutOwner,
    }),
    [session, ownerShop, loading],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

