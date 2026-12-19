import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import SelectField from '../../components/ui/SelectField'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured, supabaseConfigError } from '../../lib/supabase'

export default function OwnerAuth({ mode }) {
  const navigate = useNavigate()
  const { loginOwner, signupOwner } = useAuth()
  const isSignup = mode === 'signup'
  const [shopName, setShopName] = useState('')
  const [displayShopName, setDisplayShopName] = useState(() => localStorage.getItem('tallygo_shop_name') || '')
  const [businessType, setBusinessType] = useState('shop')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (isSignup && shopName.trim().length < 2) {
      setError('Business name must contain at least 2 non-space characters.')
      return
    }

    if (!isSupabaseConfigured) {
      setError(supabaseConfigError)
      return
    }

    setSubmitting(true)
    try {
      if (isSignup) {
        const result = await signupOwner({ email, password, shopName: shopName.trim(), businessType })
        const workspaceName = result.shop?.shop_name || shopName.trim()
        localStorage.setItem('tallygo_shop_name', workspaceName)
        setDisplayShopName(workspaceName)
        if (result.requiresConfirmation) {
          setNotice('A confirmation link has been sent to your email. Please check your inbox or spam folder, confirm your email, then sign in to open your workspace.')
          return
        }
        navigate('/owner/dashboard', { replace: true })
      } else {
        const account = await loginOwner(email, password)
        const workspaceName = account.shop.shop_name
        localStorage.setItem('tallygo_shop_name', workspaceName)
        setDisplayShopName(workspaceName)
        navigate('/owner/dashboard', { replace: true })
      }
    } catch (caughtError) {
      const message = caughtError?.message || 'Authentication failed.'
      setError(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={`owner-auth-page ${isSignup ? 'owner-auth-signup' : ''} flex min-h-screen min-w-0 items-center justify-center bg-canvas px-4 py-6 sm:py-10`}>
      <section className="w-full max-w-md min-w-0 rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-8">
        {isSignup ? (
          <div className="owner-auth-signup-logo mb-6 flex justify-start"><CodexLogo compact /></div>
        ) : (
          <div className="mb-6"><CodexLogo compact /></div>
        )}
        {displayShopName && (
          <p className={`mb-3 break-words text-center font-heading text-lg font-bold text-obsidian [overflow-wrap:anywhere] ${isSignup ? 'mt-2' : ''}`}>
            {displayShopName}
          </p>
        )}
        <h1 className="sr-only">
          {isSignup ? 'Create owner workspace' : 'Owner login'}
        </h1>
        <p className={`text-center text-sm text-slate-600 ${isSignup ? 'mt-4' : 'mt-0'}`}>
          {isSignup ? 'Register a shop, showroom or factory' : 'Sign in to manage your workspace.'}
        </p>
        <form className={`mt-6 space-y-4 ${isSignup ? 'owner-signup-form' : ''}`} onSubmit={submit}>
          {isSignup && (
            <>
              <label className="field-label">
                Business name
                <input
                  className="field-input"
                  value={shopName}
                  onChange={(event) => setShopName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={120}
                  autoComplete="organization"
                />
              </label>
              <label className="field-label">
                Business type
                <SelectField
                  className="field-input"
                  value={businessType}
                  onChange={(event) => setBusinessType(event.target.value)}
                >
                  <option value="shop">Shop</option>
                  <option value="showroom">Showroom</option>
                  <option value="factory">Factory</option>
                </SelectField>
              </label>
            </>
          )}
          <label className="field-label">
            Email
            <input
              className="field-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
            />
          </label>
          <label className="field-label">
            Password
            <input
              className="field-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
              autoComplete={isSignup ? 'new-password' : 'current-password'}
            />
          </label>
          {error && <p role="alert" className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="rounded-control border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">{notice}</p>}
          <button className="btn-primary w-full" type="submit" disabled={submitting}>
            {submitting ? 'Please wait...' : isSignup ? 'Create owner workspace' : 'Owner Login'}
          </button>
        </form>
        <button
          className="mt-5 min-h-11 w-full text-sm font-semibold text-cobalt"
          type="button"
          onClick={() => navigate(isSignup ? '/owner/login' : '/owner/signup')}
        >
          {isSignup ? 'Already registered? Login' : 'New owner? Create workspace'}
        </button>
        <button
          className="block w-full text-center text-sm font-semibold text-slate-600 transition hover:text-obsidian"
          type="button"
          onClick={() => navigate('/')}
        >
          Go To Back
        </button>
      </section>
    </main>
  )
}
