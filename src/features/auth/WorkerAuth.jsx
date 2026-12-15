import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

export default function WorkerAuth() {
  const navigate = useNavigate()
  const [mobile, setMobile] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!isSupabaseConfigured) {
      setError('Supabase configuration missing.')
      return
    }

    const normalizedMobile = mobile.replace(/\D/g, '')
    if (!/^[0-9]{10}$/.test(normalizedMobile) || !/^[0-9]{4}$/.test(pin)) {
      setError('Enter a valid 10-digit mobile number and 4-digit PIN.')
      return
    }

    setSubmitting(true)
    try {
      const { data, error: rpcError } = await supabase.rpc('verify_worker_pin', {
        p_mobile: normalizedMobile,
        p_pin: pin,
      })
      if (rpcError) throw rpcError
      if (!data || data.length === 0) {
        setError('Invalid mobile number or PIN.')
        return
      }

      const worker = data[0]
      sessionStorage.setItem('tallygo_worker_session', JSON.stringify({
        worker_id: worker.worker_id,
        shop_id: worker.shop_id,
        worker_name: worker.worker_name,
        shop_name: worker.shop_name,
      }))
      navigate('/staff/dashboard', { replace: true })
    } catch (caughtError) {
      setError(caughtError?.message || 'Worker login failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 shadow-card sm:p-8">
        <div className="mb-5"><CodexLogo compact /></div>
        <div className="mb-6 text-center">
          <p className="text-sm font-semibold text-slate-500">Assigned workplace</p>
          <h1 className="mt-1 font-heading text-[20px] font-bold text-obsidian">Staff login</h1>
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
          {error && <p role="alert" className="rounded-control border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full" type="submit" disabled={submitting}>
            {submitting ? 'Checking PIN...' : 'Continue'}
          </button>
        </form>
      </section>
    </main>
  )
}
