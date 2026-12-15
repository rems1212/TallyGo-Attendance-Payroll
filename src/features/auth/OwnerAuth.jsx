import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured } from '../../lib/supabase'

export default function OwnerAuth({ mode }) {
  const navigate = useNavigate()
  const { loginOwner, signupOwner } = useAuth()
  const isSignup = mode === 'signup'
  const [shopName, setShopName] = useState('')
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

    if (!isSupabaseConfigured) {
      setError('Supabase configuration missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }

    setSubmitting(true)
    try {
      if (isSignup) {
        await signupOwner({ email, password, shopName: shopName.trim(), businessType })
        navigate('/owner/dashboard', { replace: true })
      } else {
        await loginOwner(email, password)
        navigate('/owner/dashboard', { replace: true })
      }
    } catch (caughtError) {
      const message = caughtError?.message || 'Authentication failed.'
      setError(message)
      if (isSignup && message.toLowerCase().includes('confirm')) {
        setNotice(message)
        setError('')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 shadow-card sm:p-8">
        {isSignup ? (
          <div className="mb-6 flex justify-center"><CodexLogo /></div>
        ) : (
          <div className="mb-6"><CodexLogo compact /></div>
        )}
        <h1 className="font-heading text-[22px] font-bold text-obsidian">
          {isSignup ? 'Create owner workspace' : 'Owner login'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {isSignup ? 'Register a shop, showroom or factory.' : 'Sign in to manage your workspace.'}
        </p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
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
                <select
                  className="field-input"
                  value={businessType}
                  onChange={(event) => setBusinessType(event.target.value)}
                >
                  <option value="shop">Shop</option>
                  <option value="showroom">Showroom</option>
                  <option value="factory">Factory</option>
                </select>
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
            {submitting ? 'Please wait...' : isSignup ? 'Create workspace' : 'Login'}
          </button>
        </form>
        <button
          className="mt-5 min-h-11 w-full text-sm font-semibold text-cobalt"
          type="button"
          onClick={() => navigate(isSignup ? '/owner/login' : '/owner/signup')}
        >
          {isSignup ? 'Already registered? Login' : 'New owner? Create workspace'}
        </button>
      </section>
    </main>
  )
}
