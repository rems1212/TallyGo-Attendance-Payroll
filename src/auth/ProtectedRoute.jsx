import { Navigate } from 'react-router-dom'
import { useAuth } from './useAuth'

export function OwnerRoute({ children }) {
  const { session, loading } = useAuth()

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-600">Loading workspace...</main>
  }

  return session ? children : <Navigate to="/owner/login" replace />
}

export function WorkerRoute({ children }) {
  const workerSession = sessionStorage.getItem('tallygo_worker_session')
  return workerSession ? children : <Navigate to="/staff/login" replace />
}
