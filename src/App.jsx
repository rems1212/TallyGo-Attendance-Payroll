import { BrowserRouter, HashRouter } from 'react-router-dom'
import AppRoutes from './routes/AppRoutes'
import AppErrorBoundary from './components/ui/AppErrorBoundary'

const Router = import.meta.env.BASE_URL === '/TallyGo-Attendance-Payroll/'
  ? HashRouter
  : BrowserRouter

export default function App() {
  return (
    <Router>
      <AppErrorBoundary>
        <AppRoutes />
      </AppErrorBoundary>
    </Router>
  )
}
