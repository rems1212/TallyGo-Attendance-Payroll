import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

export default function RecoveryFactorSettings({ role }) {
  const [mobile, setMobile] = useState('')
  const [secret, setSecret] = useState('')
  const [code, setCode] = useState('')
  const [backupCodes, setBackupCodes] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const isOwner = role === 'owner'

  useEffect(() => {
    let active = true
    supabase.functions.invoke('account-recovery', { body: { action: 'sync_recovery_email' } })
      .then(({ error: invokeError }) => {
        if (active && invokeError) setError('Could not synchronize the recovery email. Try again before relying on email recovery.')
      })
      .catch(() => {
        if (active) setError('Could not synchronize the recovery email. Try again before relying on email recovery.')
      })
    return () => { active = false }
  }, [])

  async function registerMobile(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const digits = mobile.replace(/\D/g, '').slice(-10)
      if (!/^\d{10}$/.test(digits)) throw new Error('Enter a valid 10-digit Indian mobile number.')
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'register_recovery_mobile', mobile: `+91${digits}` },
      })
      if (invokeError) throw invokeError
      setNotice(data?.message || 'Registered mobile recovery method updated.')
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to register mobile recovery.')
    } finally {
      setBusy(false)
    }
  }

  async function beginTotp() {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'enroll_totp' },
      })
      if (invokeError) throw invokeError
      setSecret(data?.secret || '')
      setCode('')
      setNotice('Add the secret to your authenticator app, then enter its current 6-digit code.')
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to create an authenticator recovery factor.')
    } finally {
      setBusy(false)
    }
  }

  async function verifyTotp(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'verify_totp_enrollment', code },
      })
      if (invokeError) throw invokeError
      setSecret('')
      setCode('')
      setNotice('Authenticator recovery factor verified.')
    } catch (caughtError) {
      setError(caughtError?.message || 'The authenticator code could not be verified.')
    } finally {
      setBusy(false)
    }
  }

  async function generateBackupCodes() {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'generate_backup_codes' },
      })
      if (invokeError) throw invokeError
      setBackupCodes(Array.isArray(data?.codes) ? data.codes : [])
      setNotice('Save these codes somewhere secure. Each code can be used once; generating a new set invalidates the old set.')
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to generate backup recovery codes.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-card border border-slate-200 bg-white p-5 shadow-card">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Password recovery</p>
      <h2 className="mt-1 font-heading text-xl font-bold text-obsidian">Recovery factors</h2>
      <p className="mt-2 text-sm text-slate-600">
        Recovery factors are stored and verified by TallyGo’s server. Administrator factor changes require completed MFA.
      </p>
      {isOwner && (
        <form className="mt-5" onSubmit={registerMobile}>
          <label className="field-label">Verified Supabase Auth mobile number
            <input
              className="field-input"
              inputMode="tel"
              autoComplete="tel"
              maxLength={16}
              value={mobile}
              onChange={(event) => setMobile(event.target.value.replace(/[^\d+ ]/g, '').slice(0, 16))}
            />
          </label>
          <p className="mt-2 text-xs text-slate-500">
            Optional. This must already be verified on your Auth account. SMS delivery also requires a server-side provider configuration.
          </p>
          <button className="btn-secondary mt-3" type="submit" disabled={busy}>Register verified mobile</button>
        </form>
      )}
      <div className="mt-5 border-t border-slate-100 pt-5">
        <p className="text-sm font-semibold text-obsidian">Authenticator app</p>
        <button className="btn-secondary mt-3" type="button" onClick={beginTotp} disabled={busy}>
          Set up authenticator
        </button>
        {secret && (
          <form className="mt-4 space-y-3" onSubmit={verifyTotp}>
            <p className="break-all rounded-control border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
              Add this secret manually: <span className="font-mono font-bold">{secret}</span>
            </p>
            <label className="field-label">6-digit verification code
              <input
                className="field-input text-center"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
            </label>
            <button className="btn-primary" type="submit" disabled={busy}>Verify authenticator</button>
          </form>
        )}
      </div>
      <div className="mt-5 border-t border-slate-100 pt-5">
        <p className="text-sm font-semibold text-obsidian">Single-use backup codes</p>
        <button className="btn-secondary mt-3" type="button" onClick={generateBackupCodes} disabled={busy}>
          Generate new backup codes
        </button>
        {backupCodes.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-control border border-amber-200 bg-amber-50 p-3" aria-label="Backup recovery codes">
            {backupCodes.map((backupCode) => (
              <code className="text-center text-sm font-bold text-amber-900" key={backupCode}>{backupCode}</code>
            ))}
          </div>
        )}
      </div>
      {notice && <p className="mt-4 rounded-control border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {error && <p className="mt-4 rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
    </section>
  )
}
