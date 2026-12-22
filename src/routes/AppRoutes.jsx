import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { OwnerRoute, SuperAdminRoute, WorkerRoute } from '../auth/ProtectedRoute'
import { useAuth } from '../auth/useAuth'
import LoadingScreen from '../components/ui/LoadingScreen'

const EntryScreen = lazy(() => import('../features/auth/EntryScreen'))
const OwnerAuth = lazy(() => import('../features/auth/OwnerAuth'))
const WorkerAuth = lazy(() => import('../features/auth/WorkerAuth'))
const OwnerDashboard = lazy(() => import('../features/auth/OwnerDashboard'))
const WorkerDashboard = lazy(() => import('../features/auth/WorkerDashboard'))
const SuperAdminAuth = lazy(() => import('../features/auth/SuperAdminAuth'))
const SuperAdminDashboard = lazy(() => import('../features/auth/SuperAdminDashboard'))
const PasswordReset = lazy(() => import('../features/auth/PasswordReset'))
const WorkerCameraGate = lazy(() => import('../features/auth/WorkerCameraGate'))

function EntryRoute() {
  const { session, accountType, loading } = useAuth()

  if (loading) {
    return <LoadingScreen title="Restoring your session" description="Checking your saved sign-in securely." />
  }
  if (session && accountType === 'owner') return <Navigate to="/owner/dashboard" replace />
  if (session && accountType === 'super_admin') return <Navigate to="/master-control" replace />
  if (sessionStorage.getItem('tallygo_worker_token')) return <Navigate to="/staff/dashboard" replace />

  return <EntryScreen />
}

export default function AppRoutes() {
  return (
    <Suspense fallback={<LoadingScreen title="Loading TallyGo" description="Getting your workspace ready." />}>
      <Routes>
        <Route path="/" element={<EntryRoute />} />
        <Route path="/owner/signup" element={<OwnerAuth key="owner-signup" mode="signup" />} />
        <Route path="/owner/login" element={<OwnerAuth key="owner-login" mode="login" />} />
        <Route path="/staff/login" element={<WorkerAuth />} />
        <Route path="/master-control/login" element={<SuperAdminAuth />} />
        <Route path="/reset-password" element={<PasswordReset />} />
        <Route path="/owner/dashboard" element={<OwnerRoute><OwnerDashboard /></OwnerRoute>} />
        <Route
          path="/staff/dashboard"
          element={<WorkerRoute>{(workerSession) => <WorkerDashboard {...workerSession} />}</WorkerRoute>}
        />
        <Route
          path="/staff/camera"
          element={<WorkerRoute>{({ worker, today_attendance, updateAttendance }) => (
            <WorkerCameraGate worker={worker} todayAttendance={today_attendance} onAttendanceUpdate={updateAttendance} />
          )}</WorkerRoute>}
        />
        <Route path="/master-control" element={<SuperAdminRoute><SuperAdminDashboard /></SuperAdminRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
