import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { OwnerRoute, SuperAdminRoute, WorkerRoute } from '../auth/ProtectedRoute'

const EntryScreen = lazy(() => import('../features/auth/EntryScreen'))
const OwnerAuth = lazy(() => import('../features/auth/OwnerAuth'))
const WorkerAuth = lazy(() => import('../features/auth/WorkerAuth'))
const OwnerDashboard = lazy(() => import('../features/auth/OwnerDashboard'))
const WorkerDashboard = lazy(() => import('../features/auth/WorkerDashboard'))
const SuperAdminAuth = lazy(() => import('../features/auth/SuperAdminAuth'))
const SuperAdminDashboard = lazy(() => import('../features/auth/SuperAdminDashboard'))
const WorkerCameraGate = lazy(() => import('../features/auth/WorkerCameraGate'))

export default function AppRoutes() {
  return (
    <Suspense fallback={<main className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-600">Loading TallyGo…</main>}>
      <Routes>
        <Route path="/" element={<EntryScreen />} />
        <Route path="/owner/signup" element={<OwnerAuth mode="signup" />} />
        <Route path="/owner/login" element={<OwnerAuth mode="login" />} />
        <Route path="/staff/login" element={<WorkerAuth />} />
        <Route path="/master-control/login" element={<SuperAdminAuth />} />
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
