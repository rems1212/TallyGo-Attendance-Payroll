import { Navigate, Route, Routes } from 'react-router-dom'
import EntryScreen from '../features/auth/EntryScreen'
import OwnerAuth from '../features/auth/OwnerAuth'
import WorkerAuth from '../features/auth/WorkerAuth'
import OwnerDashboard from '../features/auth/OwnerDashboard'
import WorkerDashboard from '../features/auth/WorkerDashboard'
import SuperAdminAuth from '../features/auth/SuperAdminAuth'
import SuperAdminDashboard from '../features/auth/SuperAdminDashboard'
import WorkerCameraGate from '../features/auth/WorkerCameraGate'
import { OwnerRoute, SuperAdminRoute, WorkerRoute } from '../auth/ProtectedRoute'

export default function AppRoutes() {
  return (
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
        element={<WorkerRoute>{({ worker }) => <WorkerCameraGate worker={worker} />}</WorkerRoute>}
      />
      <Route path="/master-control" element={<SuperAdminRoute><SuperAdminDashboard /></SuperAdminRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
