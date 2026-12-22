import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import StatusModal from '../../components/ui/StatusModal'
import PasswordRecoveryModal from './PasswordRecoveryModal'
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../../lib/supabase'

export default function SuperAdminAuth() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [mfaFactor, setMfaFactor] = useState(null)
  const [mfaChallenge, setMfaChallenge] = useState(null)
  const [mfaCode, setMfaCode] = useState('')
  const [mfaSetup, setMfaSetup] = useState(null)
  const [recoveryOpen, setRecoveryOpen] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!isSupabaseConfigured) {
      setError(supabaseConfigError)
      return
    }

    setSubmitting(true)
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({ email, password })
      if (loginError) throw loginError

      const { data: authorized, error: authorizationError } = await supabase.rpc('is_super_admin')
      if (authorizationError) {
        const { error: signOutError } = await supabase.auth.signOut()
        if (signOutError) throw signOutError
        throw authorizationError
      }

      if (!authorized) {
        const { error: signOutError } = await supabase.auth.signOut()
        if (signOutError) throw signOutError
        throw new Error('This account is not authorized for Super Admin access.')
      }

      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (!assurance.error && assurance.data?.currentLevel === 'aal2') {
        navigate('/master-control', { replace: true })
        return
      }

      const factorsResult = await supabase.auth.mfa.listFactors()
      if (factorsResult.error) throw factorsResult.error
      const verifiedFactor = factorsResult.data?.totp?.find((factor) => factor.status === 'verified')
      if (verifiedFactor) {
        const challengeResult = await supabase.auth.mfa.challenge({ factorId: verifiedFactor.id })
        if (challengeResult.error) throw challengeResult.error
        setMfaFactor(verifiedFactor)
        setMfaChallenge(challengeResult.data)
      } else {
        const enrollment = await supabase.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: 'TallyGo Super Admin',
        })
        if (enrollment.error) throw enrollment.error
        setMfaSetup(enrollment.data)
        setMfaFactor(enrollment.data)
      }
    } catch (caughtError) {
      setError(caughtError?.message || 'Super Admin login failed.')
    } finally {
      setSubmitting(false)
    }

  }

  async function submitMfa(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (!mfaFactor) throw new Error('Authenticator setup is unavailable.')
      let factorId = mfaFactor.id
      let challengeId = mfaChallenge?.id

      if (!challengeId) {
        const challengeResult = await supabase.auth.mfa.challenge({ factorId })
        if (challengeResult.error) throw challengeResult.error
        challengeId = challengeResult.data.id
      }

      const verification = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: mfaCode,
      })
      if (verification.error) throw verification.error
      navigate('/master-control', { replace: true })
    } catch (caughtError) {
      setError(caughtError?.message || 'Authenticator verification failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 shadow-card sm:p-8">
        <div className="mb-6"><CodexLogo compact /></div>
        <h1 className="font-heading text-[22px] font-bold text-obsidian">Super Admin login</h1>
        <p className="mt-2 text-sm text-slate-600">Sign in with an explicitly authorized administrator account.</p>
        {mfaFactor ? (
          <form className="mt-6 space-y-4" onSubmit={submitMfa}>
            {mfaSetup?.totp && (
              <div className="rounded-control border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
                <p className="font-bold">Set up an authenticator app</p>
                {mfaSetup.totp.qr_code && (
                  <img
                    className="mx-auto my-3 h-40 w-40"
                    src={mfaSetup.totp.qr_code}
                    alt="Authenticator setup QR code"
                  />
                )}
                <p className="mt-1 break-all">Secret: <span className="font-mono">{mfaSetup.totp.secret}</span></p>
              </div>
            )}
            <label className="field-label">
              6-digit authenticator code
              <input
                className="field-input"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={mfaCode}
                onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                autoComplete="one-time-code"
              />
            </label>
            <button className="btn-primary w-full" type="submit" disabled={submitting}>
              {submitting ? 'Verifying...' : 'Verify 2FA'}
            </button>
          </form>
        ) : (
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="field-label">
            Email
            <input
              className="field-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="username"
            />
          </label>
          <label className="field-label">
            Password
            <input
              className="field-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          <button className="btn-primary w-full" type="submit" disabled={submitting}>
            {submitting ? 'Verifying...' : 'Login'}
          </button>
        </form>
        )}
        {!mfaFactor && (
          <button
            className="mt-4 min-h-11 w-full text-sm font-semibold text-cobalt"
            type="button"
            onClick={() => setRecoveryOpen(true)}
          >
            Forgot password?
          </button>
        )}
      </section>
      <StatusModal open={Boolean(error)} type="error" title="Login could not be completed" message={error} onClose={() => setError('')} actionLabel="Try again" />
      {!mfaFactor && recoveryOpen && (
        <PasswordRecoveryModal open={recoveryOpen} onClose={() => setRecoveryOpen(false)} />
      )}
    </main>
  )
}
