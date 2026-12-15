import { useNavigate } from 'react-router-dom'

export default function WorkerDashboard() {
  const navigate = useNavigate()
  let worker = null
  try {
    worker = JSON.parse(sessionStorage.getItem('tallygo_worker_session') || 'null')
  } catch {
    worker = null
  }

  function logout() {
    sessionStorage.removeItem('tallygo_worker_session')
    navigate('/staff/login', { replace: true })
  }

  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Worker portal</p>
            <h1 className="font-heading text-lg font-bold text-obsidian">{worker?.shop_name || 'Assigned Workplace'}</h1>
          </div>
          <button type="button" className="btn-secondary min-h-11 px-4" onClick={logout}>Logout</button>
        </div>
      </header>
      <section className="mx-auto max-w-3xl p-4 sm:p-8">
        <div className="rounded-card border border-slate-200 bg-white p-6 shadow-card">
          <h2 className="font-heading text-lg font-bold text-obsidian">Welcome{worker?.worker_name ? `, ${worker.worker_name}` : ''}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            PIN authentication is active. Camera attendance and payroll continue in later phases.
          </p>
        </div>
      </section>
    </main>
  )
}
