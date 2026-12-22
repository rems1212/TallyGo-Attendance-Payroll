import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import StatusModal from '../../components/ui/StatusModal'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { normalizeRecoveryIdentifier, RECOVERY_GENERIC_MESSAGE, validateRecoveryPassword } from '../../utils/recoverySecurity'

export default function PasswordReset() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const role = searchParams.get('role') === 'super_admin' ? 'super_admin' : 'owner'
  const [identifier, setIdentifier] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [mobileOtpEnabled, setMobileOtpEnabled] = useState(false)
  const [factor, setFactor] = useState('totp')
  const [code, setCode] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [step, setStep] = useState('identifier')
  const [backupCodeUsed, setBackupCodeUsed] = useState(false)
  const roleLabel = role === 'super_admin' ? 'Super Admin' : 'Owner / Manager'

  const passwordRules = useMemo(() => [
    password.length >= 12,
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ], [password])

  async function startRecovery(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (!normalizeRecoveryIdentifier(identifier)) throw new Error('Enter your registered email or mobile number.')
      if (!isSupabaseConfigured) throw new Error('Supabase configuration is missing.')
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'start', identifier: normalizeRecoveryIdentifier(identifier), role },
      })
      if (invokeError) throw invokeError
      setChallengeId(data?.challengeId || '')
      setMobileOtpEnabled(data?.mobileOtpEnabled === true)
      setStep('factor')
    } catch (caughtError) {
      setError(caughtError?.message || RECOVERY_GENERIC_MESSAGE)
    } finally {
      setSubmitting(false)
    }
  }

  async function sendMobileCode() {
    setError('')
    setSubmitting(true)
    try {
      const { error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'send_mobile', challengeId },
      })
      if (invokeError) throw invokeError
      setFactor('mobile')
      setCode('')
    } catch {
      setError(RECOVERY_GENERIC_MESSAGE)
    } finally {
      setSubmitting(false)
    }
  }

  async function verifyFactor(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (factor !== 'backup' && code.length !== 6) throw new Error('Enter the 6-digit verification code.')
      if (factor === 'backup' && !code.trim()) throw new Error('Enter one backup recovery code.')
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'verify', challengeId, factor, code: factor === 'backup' ? code.trim() : code },
      })
      if (invokeError) throw new Error(invokeError.message || 'The verification code is invalid or expired.')
      if (!data?.resetToken) throw new Error('The verification code is invalid or expired.')
      setResetToken(data.resetToken)
      setStep('password')
    } catch (caughtError) {
      setError(caughtError?.message || 'The verification code is invalid or expired.')
    } finally {
      setSubmitting(false)
    }
  }

  if (success) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
        <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 text-center shadow-card sm:p-8">
          <div className="mb-6 flex justify-center"><CodexLogo compact /></div>
          <h1 className="auth-heading-text">Password updated</h1>
          <p className="mt-2 text-sm text-slate-600">{success}</p>
          {backupCodeUsed && (
            <p className="mt-3 rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="status">
              You used a backup recovery code. Sign in and regenerate your backup recovery codes from your account security settings.
            </p>
          )}
          <div className="mt-6">
            <button
              className="btn-primary w-full"
              type="button"
              onClick={() => navigate(role === 'super_admin' ? '/master-control/login' : '/owner/login', { replace: true })}
            >
              {role === 'super_admin' ? 'Super Admin Login' : 'Owner / Manager Login'}
            </button>
          </div>
        </section>
      </main>
    )
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const passwordError = validateRecoveryPassword(password, confirmPassword)
    if (passwordError) {
      setError(passwordError)
      return
    }
    if (!isSupabaseConfigured) {
      setError('Supabase configuration is missing.')
      return
    }

    setSubmitting(true)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('account-recovery', {
        body: { action: 'reset', resetToken, password, confirmPassword },
      })
      if (invokeError) throw invokeError
      if (!data?.message) throw new Error('Unable to update password.')
      setBackupCodeUsed(Boolean(data.backupCodeUsed))
      setSuccess(data.message)
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to update password.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 shadow-card sm:p-8">
        <div className="mb-6"><CodexLogo compact /></div>
        {step === 'identifier' && (
          <>
            <h1 className="auth-heading-text text-center">{roleLabel} password recovery</h1>
            <p className="mt-2 text-center text-sm text-slate-600">Enter a registered email or mobile number.</p>
            <form className="mt-6 space-y-4" onSubmit={startRecovery}>
              <label className="field-label">
                Email or mobile number
                <input
                  className="field-input"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  required
                  autoComplete="username"
                  inputMode="email"
                  autoFocus
                />
              </label>
              <button className="btn-primary w-full" type="submit" disabled={submitting}>
                {submitting ? 'Checking...' : 'Continue'}
              </button>
            </form>
            <p className="mt-4 text-center text-xs text-slate-500" aria-live="polite">
              {RECOVERY_GENERIC_MESSAGE}
            </p>
          </>
        )}
        {step === 'factor' && (
          <>
            <h1 className="auth-heading-text text-center">Verify recovery</h1>
            <p className="mt-2 text-center text-sm text-slate-600">
              {role === 'super_admin'
                ? 'Controlled recovery requires an authenticator code or backup recovery code.'
                : 'Use your authenticator app or one unused backup recovery code.'}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2" aria-label="Recovery method">
              {['totp', 'backup'].map((method) => (
                <button
                  key={method}
                  type="button"
                  className={`min-h-11 rounded-control border px-3 text-sm font-semibold ${factor === method ? 'border-cobalt bg-blue-50 text-cobalt' : 'border-slate-200 text-slate-600'}`}
                  onClick={() => { setFactor(method); setCode('') }}
                  disabled={submitting}
                >
                  {method === 'totp' ? 'Authenticator' : 'Backup code'}
                </button>
              ))}
            </div>
            {role === 'owner' && mobileOtpEnabled ? (
              <button className="mt-3 w-full text-sm font-semibold text-cobalt" type="button" onClick={sendMobileCode} disabled={submitting}>
                Send registered mobile OTP
              </button>
            ) : role === 'owner' ? (
              <p className="mt-3 rounded-control border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600" role="status">
                SMS recovery is not enabled yet. Use your authenticator app or a backup code.
              </p>
            ) : null}
            <form className="mt-5 space-y-4" onSubmit={verifyFactor}>
              <label className="field-label">
                {factor === 'backup' ? 'Backup recovery code' : factor === 'mobile' ? 'Mobile 6-digit code' : '6-digit authenticator code'}
                <input
                  className="field-input text-center"
                  value={code}
                  onChange={(event) => setCode(factor === 'backup'
                    ? event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32)
                    : event.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode={factor === 'backup' ? 'text' : 'numeric'}
                  maxLength={factor === 'backup' ? 32 : 6}
                  required
                  autoComplete="one-time-code"
                  autoFocus
                />
              </label>
              <button className="btn-primary w-full" type="submit" disabled={submitting}>
                {submitting ? 'Verifying...' : 'Verify recovery'}
              </button>
            </form>
            <button
              className="mt-4 w-full text-sm font-semibold text-slate-600"
              type="button"
              onClick={() => { setStep('identifier'); setChallengeId(''); setCode('') }}
            >
              Change identifier
            </button>
          </>
        )}
        {step === 'password' && (
          <>
            <h1 className="auth-heading-text text-center">Set a new password</h1>
            <p className="mt-2 text-center text-sm text-slate-600">Enter a strong password. Your active sessions will be revoked.</p>
            <form className="mt-6 space-y-4" onSubmit={submit}>
              <label className="field-label">
                New password
                <input className="field-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} required autoComplete="new-password" />
              </label>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-500" aria-label="Password requirements">
                {['12+ characters', 'lowercase', 'uppercase', 'number', 'special character'].map((rule, index) => (
                  <span key={rule} className={passwordRules[index] ? 'text-emerald-700' : ''}>{passwordRules[index] ? '✓' : '○'} {rule}</span>
                ))}
              </div>
              <label className="field-label">
                Confirm password
                <input className="field-input" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={12} required autoComplete="new-password" />
              </label>
              <button className="btn-primary w-full" type="submit" disabled={submitting}>
                {submitting ? 'Updating...' : 'Update password'}
              </button>
            </form>
          </>
        )}
      </section>
      <StatusModal open={Boolean(error)} type="error" title="Password could not be updated" message={error} onClose={() => setError('')} actionLabel="Try again" />
    </main>
  )
}
