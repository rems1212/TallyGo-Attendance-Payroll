import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import TallyGoLogo from '../../components/brand/TallyGoLogo'
import BrandFooter from '../../components/brand/BrandFooter'
import StatusModal from '../../components/ui/StatusModal'
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../../lib/supabase'
import { LAST_ROLE_KEY, WORKER_ACTIVITY_KEY } from '../../utils/sessionTimeout'

async function getWorkerAuthError(error) {
  const response = error?.context
  if (response instanceof Response) {
    try {
      const payload = await response.clone().json()
      if (typeof payload?.error === 'string') return payload.error
    } catch {
      return error?.message || 'Worker login failed.'
    }
  }
  return error?.message || 'Worker login failed.'
}

export default function WorkerAuth() {
  const navigate = useNavigate()
  const location = useLocation()
  const [mobile, setMobile] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!isSupabaseConfigured) {
      setError(supabaseConfigError)
      return
    }

    const normalizedMobile = mobile.replace(/\D/g, '')
    if (!/^[0-9]{10}$/.test(normalizedMobile) || !/^[0-9]{4}$/.test(pin)) {
      setError('Enter a valid 10-digit mobile number and 4-digit PIN.')
      return
    }

    setSubmitting(true)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('worker-auth', {
        body: { action: 'login', mobile: normalizedMobile, pin },
      })
      if (invokeError) throw invokeError
      if (!data?.token) throw new Error('Worker login returned an invalid session.')

      sessionStorage.setItem('tallygo_worker_token', data.token)
      sessionStorage.setItem(WORKER_ACTIVITY_KEY, String(Date.now()))
      localStorage.setItem(LAST_ROLE_KEY, 'staff')
      navigate(data.camera_required ? '/staff/camera' : '/staff/dashboard', { replace: true })
    } catch (caughtError) {
      setError(await getWorkerAuthError(caughtError))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="worker-auth-page flex min-h-screen min-w-0 flex-col items-center bg-canvas px-4 pt-6 pb-4 sm:pt-10 sm:pb-4">
      <section className="my-auto w-full max-w-md min-w-0 rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-8">
        <div className="mb-5 flex h-12 justify-center sm:mb-6 sm:h-14"><TallyGoLogo /></div>
        <div className="mb-6">
          <h1 className="auth-heading-text text-center">Staff / Worker Login</h1>
        </div>
        <form className="space-y-4" onSubmit={submit}>
          <label className="field-label">
            Mobile number
            <input
              className="field-input"
              type="tel"
              inputMode="tel"
              value={mobile}
              onChange={(event) => setMobile(event.target.value)}
              pattern="[0-9]{10}"
              maxLength={10}
              autoComplete="tel"
              required
            />
          </label>
          <label className="field-label">
            4-digit PIN
            <input
              className="field-input"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              pattern="[0-9]{4}"
              maxLength={4}
              autoComplete="off"
              required
            />
          </label>
          <button className="btn-primary w-full" type="submit" disabled={submitting}>
            {submitting ? 'Checking PIN...' : 'Continue'}
          </button>
          <button
            type="button"
            className="block w-full text-center text-sm font-semibold text-slate-600 transition hover:text-obsidian"
            onClick={() => navigate('/')}
          >
            Go To Back
          </button>
        </form>
      </section>
      <BrandFooter />
      <StatusModal
        open={Boolean(location.state?.logoutWarning)}
        type="warning"
        title="Signed out securely"
        message={`Server session revocation failed: ${location.state?.logoutWarning || ''}`}
        onClose={() => navigate('/staff/login', { replace: true, state: null })}
        actionLabel="OK"
      />
      <StatusModal open={Boolean(error)} type="error" title="Staff login failed" message={error} onClose={() => setError('')} actionLabel="Try again" />
    </main>
  )
}
