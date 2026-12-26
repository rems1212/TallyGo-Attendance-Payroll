import { useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth'
import { useIdleTimeout } from './useIdleTimeout'
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../lib/supabase'
import { WORKER_ACTIVITY_KEY } from '../utils/sessionTimeout'
import LoadingScreen from '../components/ui/LoadingScreen'
import ErrorSupportCard from '../components/support/ErrorSupportCard'

function LoadingPage({ label }) {
  const isWorkspace = label === 'Loading workspace...'
  const isAdministrator = label === 'Verifying administrator...'

  return (
    <LoadingScreen
      title={isWorkspace ? 'Preparing your workspace' : isAdministrator ? 'Verifying secure access' : 'Checking your session'}
      description={isWorkspace
        ? 'Loading your attendance, payroll and team data.'
        : isAdministrator
          ? 'Securely verifying your administrator access.'
          : 'Checking your account and attendance details.'}
    />
  )
}

export function OwnerRoute({ children }) {
  const { session, ownerShop, accountType, authError, loading } = useAuth()

  if (loading) return <LoadingPage label="Loading workspace..." />
  if (!session) return <Navigate to="/owner/login" replace />
  if (accountType === 'super_admin') return <Navigate to="/master-control" replace />
  if (authError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <section className="w-full max-w-lg space-y-3 rounded-card border border-red-200 bg-white p-4 shadow-card">
          <p role="alert" className="rounded-control bg-red-50 p-4 text-sm text-red-700">
            Unable to load your owner workspace: {authError}
          </p>
          <ErrorSupportCard compact errorCode="OWNER_WORKSPACE_UNAVAILABLE" orgName={ownerShop?.shop_name} />
        </section>
      </main>
    )
  }
  if (accountType !== 'owner' || !ownerShop) return <Navigate to="/owner/login" replace />
  return children
}

export function SuperAdminRoute({ children }) {
  const { session, accountType, authError, loading } = useAuth()
  const sessionAccessToken = session?.access_token
  const [mfaCheck, setMfaCheck] = useState({ sessionId: '', status: 'checking' })

  useEffect(() => {
    let active = true
    if (!sessionAccessToken || accountType !== 'super_admin') return undefined
    const sessionId = sessionAccessToken
    supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      .then(({ data, error }) => {
        if (!active) return
        setMfaCheck({
          sessionId,
          status: !error && data?.currentLevel === 'aal2' ? 'verified' : 'required',
        })
      })
      .catch(() => {
        if (active) setMfaCheck({ sessionId, status: 'required' })
      })
    return () => {
      active = false
    }
  }, [sessionAccessToken, accountType])

  const mfaStatus = accountType === 'super_admin' && session
    ? mfaCheck.sessionId === sessionAccessToken ? mfaCheck.status : 'checking'
    : 'not_authorized'

  if (loading) return <LoadingPage label="Verifying administrator..." />
  if (!session) return <Navigate to="/master-control/login" replace />
  if (authError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <p role="alert" className="max-w-lg rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Unable to verify administrator access: {authError}
        </p>
      </main>
    )
  }
  if (accountType !== 'super_admin') return <Navigate to="/master-control/login" replace />
  if (mfaStatus === 'checking') return <LoadingPage label="Verifying administrator..." />
  if (mfaStatus === 'required') return <Navigate to="/master-control/login" replace />
  return children
}

export function WorkerRoute({ children }) {
  const location = useLocation()
  const [worker, setWorker] = useState(null)
  const [workerData, setWorkerData] = useState(null)
  const [status, setStatus] = useState(() => {
    const token = sessionStorage.getItem('tallygo_worker_token')
    if (!token) return 'signed_out'
    return isSupabaseConfigured ? 'checking' : 'error'
  })
  const [message, setMessage] = useState(() => (
    sessionStorage.getItem('tallygo_worker_token') && !isSupabaseConfigured ? supabaseConfigError : ''
  ))
  const [retry, setRetry] = useState(0)
  const expireWorkerSession = useCallback(() => {
    sessionStorage.removeItem('tallygo_worker_token')
    sessionStorage.removeItem(WORKER_ACTIVITY_KEY)
    setWorker(null)
    setWorkerData(null)
    setStatus('signed_out')
  }, [])

  useIdleTimeout({
    active: Boolean(sessionStorage.getItem('tallygo_worker_token')),
    key: WORKER_ACTIVITY_KEY,
    storageType: 'session',
    onExpire: expireWorkerSession,
  })

  useEffect(() => {
    let active = true
    let expiryTimeout
    let autoClockOutTimeout
    const token = sessionStorage.getItem('tallygo_worker_token')

    if (!token || !isSupabaseConfigured) return undefined

    supabase.functions.invoke('worker-auth', {
      body: { action: 'session', include_history: location.pathname === '/staff/dashboard' },
      headers: { Authorization: `Bearer ${token}` },
    }).then(({ data, error }) => {
      if (error) throw error
      if (!data?.worker) throw new Error('Worker session could not be verified.')
      if (!active) return
      const expiresAt = new Date(data.expires_at).getTime()
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        sessionStorage.removeItem('tallygo_worker_token')
        setStatus('signed_out')
        return
      }
      setWorker(data.worker)
      setWorkerData(data)
      setStatus('authenticated')
      expiryTimeout = window.setTimeout(() => {
        sessionStorage.removeItem('tallygo_worker_token')
        setWorker(null)
        setStatus('signed_out')
      }, expiresAt - Date.now())

      if (data.auto_clock_out_at && data.today_attendance && !data.today_attendance.check_out_time) {
        const autoClockOutAt = new Date(data.auto_clock_out_at).getTime()
        if (Number.isFinite(autoClockOutAt)) {
          autoClockOutTimeout = window.setTimeout(async () => {
            try {
              const { data: refreshedData, error: refreshError } = await supabase.functions.invoke('worker-auth', {
                body: { action: 'session', include_history: location.pathname === '/staff/dashboard' },
                headers: { Authorization: `Bearer ${token}` },
              })
              if (refreshError) throw refreshError
              if (!active || !refreshedData?.worker) return
              setWorker(refreshedData.worker)
              setWorkerData(refreshedData)
            } catch (refreshError) {
              if (active) {
                console.error('Unable to refresh worker attendance after the shift cutoff:', refreshError?.message || 'Unknown error')
                setMessage(refreshError?.message || 'Unable to refresh attendance after shift cutoff.')
                setStatus('error')
              }
            }
          }, Math.min(Math.max(autoClockOutAt - Date.now() + 1500, 1000), expiresAt - Date.now()))
        }
      }
    }).catch((error) => {
      if (!active) return
      const responseStatus = error?.context?.status
      if (responseStatus === 401 || responseStatus === 403) {
        sessionStorage.removeItem('tallygo_worker_token')
        setStatus('signed_out')
        return
      }
      setMessage(error?.message || 'Unable to verify worker session.')
      setStatus('error')
    })

    return () => {
      active = false
      if (expiryTimeout) window.clearTimeout(expiryTimeout)
      if (autoClockOutTimeout) window.clearTimeout(autoClockOutTimeout)
    }
  }, [retry, location.pathname])

  if (status === 'checking') return <LoadingPage label="Verifying worker session..." />
  if (status === 'signed_out') return <Navigate to="/staff/login" replace />
  if (status === 'error') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas p-4">
        <section className="w-full max-w-lg space-y-3">
          <p role="alert" className="rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {message}
          </p>
          <ErrorSupportCard compact errorCode="WORKER_SESSION_UNAVAILABLE" />
        </section>
        <button
          className="btn-secondary px-4"
          type="button"
          onClick={() => {
            setMessage('')
            setStatus('checking')
            setRetry((value) => value + 1)
          }}
        >
          Retry session check
        </button>
      </main>
    )
  }
  const canClockIn = workerData?.camera_required && !workerData?.today_attendance
  const canClockOut = Boolean(workerData?.today_attendance && !workerData.today_attendance.check_out_time)
  const hasTodayAttendance = Boolean(workerData?.today_attendance)
  if (canClockIn && location.pathname !== '/staff/camera') {
    return <Navigate to="/staff/camera" replace />
  }
  if (!canClockIn && !canClockOut && !hasTodayAttendance && location.pathname === '/staff/camera') {
    return <Navigate to="/staff/dashboard" replace />
  }
  const updateAttendance = (todayAttendance) => {
    setWorkerData((current) => ({
      ...current,
      today_attendance: todayAttendance,
      attendance_done: true,
      camera_required: false,
    }))
  }
  return children({ worker, ...workerData, updateAttendance })
}
