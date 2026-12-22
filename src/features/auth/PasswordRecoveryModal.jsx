import { useEffect, useState } from 'react'
import StatusModal from '../../components/ui/StatusModal'
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../../lib/supabase'
import { PASSWORD_RECOVERY_MODAL_KEY } from '../../utils/authRecovery'

function getRecoveryError(error, fallback) {
  const message = error?.message || ''
  if (error?.status === 504 || /HTTP 504|gateway timeout/i.test(message)) {
    return 'The email service timed out. Please check the Supabase SMTP settings and try again later.'
  }
  if (error?.status === 429 || /rate.?limit|too many requests/i.test(message)) {
    return 'Too many email requests. Wait before trying again, or configure custom SMTP in Supabase.'
  }
  return message || fallback
}

export default function PasswordRecoveryModal({ open, onClose }) {
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resendIn, setResendIn] = useState(0)

  useEffect(() => {
    if (!open || resendIn <= 0) return undefined
    const timeout = window.setTimeout(() => setResendIn((value) => value - 1), 1000)
    return () => window.clearTimeout(timeout)
  }, [open, resendIn])

  async function sendOtp(event) {
    event?.preventDefault()
    setError('')
    setNotice('')

    if (!isSupabaseConfigured) {
      setError(supabaseConfigError)
      return
    }

    setSubmitting(true)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizedEmail)
      if (resetError) throw resetError
      setEmail(normalizedEmail)
      setStep('otp')
      setResendIn(60)
      setNotice('If an account exists for this email, a 6-digit reset code has been sent. Check your inbox and spam folder.')
    } catch (caughtError) {
      setError(getRecoveryError(caughtError, 'Unable to send a reset code.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function verifyOtp(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (otp.length !== 6) {
      setError('Enter the 6-digit code from your email.')
      return
    }
    if (!isSupabaseConfigured) {
      setError(supabaseConfigError)
      return
    }

    setSubmitting(true)
    sessionStorage.setItem(PASSWORD_RECOVERY_MODAL_KEY, 'true')
    try {
      const { error: verificationError } = await supabase.auth.verifyOtp({
        email,
        token: otp,
        type: 'recovery',
      })
      if (verificationError) throw verificationError
      setStep('password')
      setNotice('Email verified. Set your new password below.')
    } catch (caughtError) {
      sessionStorage.removeItem(PASSWORD_RECOVERY_MODAL_KEY)
      setError(getRecoveryError(caughtError, 'The code is invalid or expired. Request a new code and try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function updatePassword(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Password and confirm password do not match.')
      return
    }

    setSubmitting(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      sessionStorage.removeItem(PASSWORD_RECOVERY_MODAL_KEY)

      let signOutIssue = ''
      try {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
        if (signOutError) signOutIssue = signOutError.message
      } catch (caughtError) {
        signOutIssue = caughtError?.message || 'Unknown error'
      }

      setNotice(signOutIssue
        ? 'Your password was updated. The recovery session could not be cleared; close this dialog and sign in again.'
        : 'Your password was updated. Sign in with your new password.')
      setStep('success')
    } catch (caughtError) {
      setError(getRecoveryError(caughtError, 'Unable to update password.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function closeModal() {
    if (submitting) return
    setError('')

    if (step === 'password' && isSupabaseConfigured) {
      try {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
        if (signOutError) throw signOutError
      } catch (caughtError) {
        setError(caughtError?.message || 'Unable to clear the recovery session. Try again.')
        return
      }
    }

    sessionStorage.removeItem(PASSWORD_RECOVERY_MODAL_KEY)
    onClose()
  }

  if (!open) return null

  return (
    <>
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-obsidian/50 p-4 backdrop-blur-sm">
        <section
          className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-card border border-slate-200 bg-white p-6 shadow-2xl sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-labelledby="password-recovery-title"
        >
          <button
            className="absolute right-3 top-3 min-h-10 min-w-10 rounded-full text-xl text-slate-500 hover:bg-slate-100"
            type="button"
            onClick={closeModal}
            disabled={submitting}
            aria-label="Close password recovery"
          >
            ×
          </button>
          <h2 id="password-recovery-title" className="pr-10 font-heading text-xl font-bold text-obsidian">
            {step === 'email' ? 'Reset your password' : step === 'otp' ? 'Verify your email' : step === 'password' ? 'Choose a new password' : 'Password updated'}
          </h2>
          {step === 'email' && (
            <>
              <p className="mt-2 text-sm text-slate-600">Enter the email address registered to your account. We’ll send a one-time reset code.</p>
              <form className="mt-5 space-y-4" onSubmit={sendOtp}>
                <label className="field-label">
                  Account email
                  <input
                    className="field-input"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="email"
                    autoFocus
                  />
                </label>
                <button className="btn-primary w-full" type="submit" disabled={submitting}>
                  {submitting ? 'Sending code...' : 'Send OTP'}
                </button>
              </form>
            </>
          )}
          {step === 'otp' && (
            <>
              <p className="mt-2 text-sm text-slate-600">Enter the 6-digit code sent to <span className="font-semibold">{email}</span>.</p>
              <form className="mt-5 space-y-4" onSubmit={verifyOtp}>
                <label className="field-label">
                  Email OTP
                  <input
                    className="field-input text-center text-lg tracking-[0.35em]"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    autoComplete="one-time-code"
                    autoFocus
                  />
                </label>
                <button className="btn-primary w-full" type="submit" disabled={submitting}>
                  {submitting ? 'Verifying...' : 'Verify OTP'}
                </button>
              </form>
              <div className="mt-3 flex items-center justify-between gap-3">
                <button className="text-sm font-semibold text-slate-600" type="button" onClick={() => { setStep('email'); setNotice(''); setError('') }}>
                  Change email
                </button>
                <button
                  className="text-sm font-semibold text-cobalt disabled:cursor-not-allowed disabled:opacity-50"
                  type="button"
                  onClick={() => sendOtp()}
                  disabled={submitting || resendIn > 0}
                >
                  {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
                </button>
              </div>
            </>
          )}
          {step === 'password' && (
            <>
              <p className="mt-2 text-sm text-slate-600">Your email is verified. Enter and confirm your new password.</p>
              <form className="mt-5 space-y-4" onSubmit={updatePassword}>
                <label className="field-label">
                  New password
                  <input
                    className="field-input"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={8}
                    required
                    autoComplete="new-password"
                    autoFocus
                  />
                </label>
                <label className="field-label">
                  Confirm password
                  <input
                    className="field-input"
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    minLength={8}
                    required
                    autoComplete="new-password"
                  />
                </label>
                <button className="btn-primary w-full" type="submit" disabled={submitting}>
                  {submitting ? 'Changing password...' : 'Change password'}
                </button>
              </form>
            </>
          )}
          {step === 'success' && (
            <div className="mt-4">
              <p className="rounded-control border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>
              <button className="btn-primary mt-5 w-full" type="button" onClick={closeModal}>
                Back to login
              </button>
            </div>
          )}
          {notice && step !== 'success' && (
            <p className="mt-4 rounded-control border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800" role="status">{notice}</p>
          )}
        </section>
      </div>
      <StatusModal
        open={Boolean(error)}
        type="error"
        title="Password recovery failed"
        message={error}
        onClose={() => setError('')}
        actionLabel="Try again"
      />
    </>
  )
}
