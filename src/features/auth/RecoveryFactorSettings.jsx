import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { supabase } from '../../lib/supabase'
import { getFunctionErrorMessage } from '../../utils/functionError'
import { createRecoveryTotpUri } from '../../utils/recoveryTotp'

export default function RecoveryFactorSettings() {
  const { session } = useAuth()
  const [secret, setSecret] = useState('')
  const [qrCode, setQrCode] = useState('')
  const [qrError, setQrError] = useState('')
  const [code, setCode] = useState('')
  const [backupCodes, setBackupCodes] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    supabase.functions.invoke('account-recovery', { body: { action: 'sync_recovery_email' } })
      .then(async ({ error: invokeError }) => {
        if (active && invokeError) {
          const message = await getFunctionErrorMessage(
            invokeError,
            'Could not synchronize the recovery email. Try again before relying on email recovery.',
          )
          if (active) setError(message)
        }
      })
      .catch(() => {
        if (active) setError('Could not synchronize the recovery email. Try again before relying on email recovery.')
      })
    return () => { active = false }
  }, [])

  async function beginTotp() {
    setError('')
    setNotice('')
    setQrCode('')
    setQrError('')
    setBusy(true)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'enroll_totp' },
      })
      if (invokeError) {
        throw new Error(await getFunctionErrorMessage(invokeError, 'Unable to create an authenticator recovery factor.'))
      }
      if (!data?.secret) throw new Error('Authenticator setup did not return a secret.')
      setSecret(data.secret)
      setCode('')
      try {
        const { default: qrGenerator } = await import('qrcode')
        const image = await qrGenerator.toDataURL(
          createRecoveryTotpUri(data.secret, session?.user?.email),
          { margin: 2, width: 240, errorCorrectionLevel: 'M' },
        )
        setQrCode(image)
        setNotice('Scan this QR with your authenticator app, then enter its current 6-digit code.')
      } catch {
        setQrError('Could not display the QR code. Use the manual setup key below instead.')
        setNotice('Add the setup key to your authenticator app, then enter its current 6-digit code.')
      }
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
      if (invokeError) {
        throw new Error(await getFunctionErrorMessage(invokeError, 'The authenticator code could not be verified.'))
      }
      setSecret('')
      setQrCode('')
      setQrError('')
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
      if (invokeError) {
        throw new Error(await getFunctionErrorMessage(invokeError, 'Unable to generate backup recovery codes.'))
      }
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
        Only authenticator codes and one-time backup codes are supported. Recovery factors are stored and verified by TallyGo’s server. Administrator factor changes require completed MFA.
      </p>
      <div className="mt-5 border-t border-slate-100 pt-5">
        <p className="text-sm font-semibold text-obsidian">Authenticator app</p>
        <button className="btn-secondary mt-3" type="button" onClick={beginTotp} disabled={busy}>
          Set up authenticator
        </button>
        {secret && (
          <form className="mt-4 space-y-3" onSubmit={verifyTotp}>
            {qrCode && (
              <div className="rounded-control border border-blue-200 bg-blue-50 p-4 text-center text-sm text-blue-800">
                <p className="font-semibold">Scan with your authenticator app</p>
                <img
                  className="mx-auto mt-3 h-60 w-60 rounded-control bg-white p-2"
                  src={qrCode}
                  alt="TallyGo recovery authenticator QR code"
                />
                <p className="mt-2 text-xs">Keep this QR private. Anyone who scans it can generate recovery codes.</p>
              </div>
            )}
            {qrError && <p className="text-sm text-amber-800" role="status">{qrError}</p>}
            <details className="rounded-control border border-slate-200 bg-slate-50 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                Can’t scan? Enter setup key manually
              </summary>
              <p className="mt-2 break-all text-xs text-slate-700">
                Setup key: <span className="font-mono font-bold">{secret}</span>
              </p>
            </details>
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
