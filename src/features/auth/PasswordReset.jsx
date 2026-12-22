import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import StatusModal from '../../components/ui/StatusModal'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

export default function PasswordReset() {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (success) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
        <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 text-center shadow-card sm:p-8">
          <div className="mb-6 flex justify-center"><CodexLogo compact /></div>
          <h1 className="auth-heading-text">Password updated</h1>
          <p className="mt-2 text-sm text-slate-600">{success}</p>
          <div className="mt-6 grid gap-3">
            <button className="btn-primary w-full" type="button" onClick={() => navigate('/owner/login', { replace: true })}>
              Owner / Manager Login
            </button>
            <button className="btn-secondary w-full" type="button" onClick={() => navigate('/master-control/login', { replace: true })}>
              Super Admin Login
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

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Password and confirm password do not match.')
      return
    }
    if (!isSupabaseConfigured) {
      setError('Supabase configuration is missing.')
      return
    }

    setSubmitting(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      setSuccess('Your password has been updated successfully.')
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
        <h1 className="auth-heading-text text-center">Set a new password</h1>
        <p className="mt-2 text-center text-sm text-slate-600">Enter and confirm your new account password.</p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="field-label">
            New password
            <input className="field-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required autoComplete="new-password" />
          </label>
          <label className="field-label">
            Confirm password
            <input className="field-input" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required autoComplete="new-password" />
          </label>
          <button className="btn-primary w-full" type="submit" disabled={submitting}>
            {submitting ? 'Updating...' : 'Update password'}
          </button>
        </form>
      </section>
      <StatusModal open={Boolean(error)} type="error" title="Password could not be updated" message={error} onClose={() => setError('')} actionLabel="Try again" />
    </main>
  )
}
