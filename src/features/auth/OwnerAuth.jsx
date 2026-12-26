import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import TallyGoLogo from '../../components/brand/TallyGoLogo'
import SelectField from '../../components/ui/SelectField'
import StatusModal from '../../components/ui/StatusModal'
import BrandFooter from '../../components/brand/BrandFooter'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured, supabaseConfigError } from '../../lib/supabase'
import { SignupPlanSelectionModal } from './OwnerBilling'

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
  const [createdWorkspace, setCreatedWorkspace] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [planSelected, setPlanSelected] = useState(false)
  const [paidPlanSelected, setPaidPlanSelected] = useState(false)
  const [planModalOpen, setPlanModalOpen] = useState(false)

  useEffect(() => {
    if (!isSignup) return undefined
    const timer = window.setTimeout(() => setPlanModalOpen(true), 2000)
    return () => window.clearTimeout(timer)
  }, [isSignup])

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
    if (isSignup && !planSelected) {
      setError('Choose a TallyGo plan or start the 10-day free trial before creating your workspace.')
      setPlanModalOpen(true)
      return
    }

    setSubmitting(true)
    try {
      if (isSignup) {
        const result = await signupOwner({ email, password, shopName: shopName.trim(), businessType, planTier: businessType })
        if (result.requiresConfirmation) {
          setCreatedWorkspace(true)
          setNotice('A confirmation link has been sent to your email. Please check your inbox or spam folder, confirm your email, then sign in to open your workspace.')
          return
        }
        navigate('/owner/dashboard', { replace: true })
      } else {
        const account = await loginOwner(email, password)
        const workspaceName = account.shop.shop_name
        localStorage.setItem('tallygo_shop_name', workspaceName)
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
    <main className={`owner-auth-page ${isSignup ? 'owner-auth-signup' : ''} flex min-h-screen min-w-0 flex-col items-center bg-canvas px-4 pt-6 pb-4 sm:pt-10 sm:pb-4`}>
      <section className="my-auto w-full max-w-md min-w-0 rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-8">
        <div className={`mb-5 flex h-12 justify-center sm:mb-6 sm:h-14 ${isSignup ? 'owner-auth-signup-logo' : ''}`}><TallyGoLogo /></div>
        <h1 className="sr-only">
          {isSignup ? 'Create owner workspace' : 'Owner login'}
        </h1>
        <p className={`auth-heading-text text-center ${isSignup ? 'mt-1' : 'mt-0'}`}>
          {createdWorkspace
            ? 'Workspace created'
            : isSignup
              ? 'Create owner workspace'
              : 'Sign in to manage your workspace'}
        </p>
        {createdWorkspace ? (
          <div className="mt-6">
            <button
              className="btn-primary mt-5 w-full"
              type="button"
              onClick={() => navigate('/owner/login')}
            >
              Owner Login
            </button>
          </div>
        ) : (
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
                  disabled={paidPlanSelected}
                  aria-label={paidPlanSelected ? 'Business type locked to selected paid plan' : 'Business type'}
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
          <button className="btn-primary w-full" type="submit" disabled={submitting}>
            {submitting ? 'Please wait...' : isSignup ? 'Create owner workspace' : 'Owner Login'}
          </button>
        </form>
        )}
        {!createdWorkspace && (
          <>
            {!isSignup && (
              <button
                className="mt-4 min-h-11 w-full text-sm font-semibold text-cobalt"
                type="button"
                onClick={() => navigate('/reset-password?role=owner')}
              >
                Forgot password?
              </button>
            )}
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
          </>
        )}
      </section>
      <BrandFooter />
      <StatusModal
        open={Boolean(error)}
        type="error"
        title="Unable to continue"
        message={error}
        onClose={() => setError('')}
        actionLabel="Try again"
      />
      <StatusModal
        open={Boolean(notice)}
        type="success"
        title={createdWorkspace ? 'Workspace created' : 'Update complete'}
        message={notice}
        onClose={() => setNotice('')}
        actionLabel={createdWorkspace ? 'Continue to login' : 'OK'}
        onAction={createdWorkspace ? () => { setNotice(''); navigate('/owner/login') } : () => setNotice('')}
      />
      {isSignup && planModalOpen && (
        <SignupPlanSelectionModal
          open={planModalOpen}
          selectedType={businessType}
          planSelected={planSelected}
          onClose={() => setPlanModalOpen(false)}
          onChoose={(planTier) => {
            setBusinessType(planTier)
            setPlanSelected(true)
            setPaidPlanSelected(true)
            setPlanModalOpen(false)
          }}
          onFreeTrial={() => {
            setPlanSelected(true)
            setPaidPlanSelected(false)
            setPlanModalOpen(false)
          }}
        />
      )}
    </main>
  )
}
