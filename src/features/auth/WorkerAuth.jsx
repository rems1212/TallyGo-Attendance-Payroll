import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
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
  const [shopName, setShopName] = useState(() => localStorage.getItem('tallygo_shop_name') || '')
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
      if (data.worker?.shop_name) {
        localStorage.setItem('tallygo_shop_name', data.worker.shop_name)
        setShopName(data.worker.shop_name)
      }
      navigate(data.camera_required ? '/staff/camera' : '/staff/dashboard', { replace: true })
    } catch (caughtError) {
      setError(await getWorkerAuthError(caughtError))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="worker-auth-page flex min-h-screen min-w-0 items-center justify-center bg-canvas px-4 py-6 sm:py-10">
      <section className="w-full max-w-md min-w-0 rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-8">
        <div className="mb-5"><CodexLogo compact /></div>
        <div className="mb-6">
          <p className="break-words text-center font-heading text-lg font-bold text-obsidian [overflow-wrap:anywhere]">
            {shopName || 'Assigned workplace'}
          </p>
          <h1 className="mt-1 text-center font-heading text-xl font-bold text-obsidian">Staff login</h1>
        </div>
        {location.state?.logoutWarning && (
          <p role="status" className="mb-4 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Signed out on this device. Server session revocation failed: {location.state.logoutWarning}
          </p>
        )}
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
          {error && <p role="alert" className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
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
    </main>
  )
}
