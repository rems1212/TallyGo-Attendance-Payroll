import { Navigate, Route, Routes } from 'react-router-dom'
import EntryScreen from '../features/auth/EntryScreen'
import OwnerAuth from '../features/auth/OwnerAuth'
import WorkerAuth from '../features/auth/WorkerAuth'
import OwnerDashboard from '../features/auth/OwnerDashboard'
import WorkerDashboard from '../features/auth/WorkerDashboard'
import { OwnerRoute, WorkerRoute } from '../auth/ProtectedRoute'

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<EntryScreen />} />
      <Route path="/owner/signup" element={<OwnerAuth mode="signup" />} />
      <Route path="/owner/login" element={<OwnerAuth mode="login" />} />
      <Route path="/staff/login" element={<WorkerAuth />} />
      <Route path="/owner/dashboard" element={<OwnerRoute><OwnerDashboard /></OwnerRoute>} />
      <Route path="/staff/dashboard" element={<WorkerRoute><WorkerDashboard /></WorkerRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
