import { useNavigate } from 'react-router-dom'
import Icon from '../../components/ui/Icon'
import { useAuth } from '../../auth/useAuth'

export default function OwnerDashboard() {
  const { ownerShop, logoutOwner } = useAuth()
  const navigate = useNavigate()

  async function logout() {
    await logoutOwner()
    navigate('/owner/login', { replace: true })
  }

  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-control bg-obsidian text-white">
              <Icon name="store" size={22} />
            </span>
            <div>
              <p className="text-xs font-medium text-slate-500">Owner workspace</p>
              <h1 className="font-heading text-lg font-bold text-obsidian">{ownerShop?.shop_name || 'Your Workspace'}</h1>
            </div>
          </div>
          <button type="button" className="btn-secondary min-h-11 px-4" onClick={logout}>Logout</button>
        </div>
      </header>
      <section className="mx-auto max-w-5xl p-4 sm:p-8">
        <div className="rounded-card border border-slate-200 bg-white p-6 shadow-card">
          <h2 className="font-heading text-lg font-bold text-obsidian">Workspace ready</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Authentication and data isolation are active. Shop setup and staff management continue in Phase 2.
          </p>
        </div>
      </section>
    </main>
  )
}
