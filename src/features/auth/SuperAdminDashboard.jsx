import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import Icon from '../../components/ui/Icon'
import StatusModal from '../../components/ui/StatusModal'
import RecoveryFactorSettings from './RecoveryFactorSettings'
import { useAuth } from '../../auth/useAuth'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

function formatDate(value) {
  if (!value) return 'No trial end date'
  return new Date(value).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export default function SuperAdminDashboard() {
  const navigate = useNavigate()
  const { logoutOwner } = useAuth()
  const [shops, setShops] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    async function load() {
      if (!isSupabaseConfigured) {
        setError('Supabase configuration is missing.')
        setLoading(false)
        return
      }
      const { data, error: rpcError } = await supabase.rpc('list_super_admin_shops')
      if (!active) return
      if (rpcError) setError(rpcError.message)
      else setShops(data || [])
      setLoading(false)
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  async function updateStatus(shop, status, trialEndsAt) {
    setError('')
    setNotice('')
    const { error: rpcError } = await supabase.rpc('set_super_admin_shop_status', {
      p_shop_id: shop.id,
      p_plan_status: status,
      p_trial_ends_at: trialEndsAt || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      return
    }
    setShops((current) => current.map((item) => (
      item.id === shop.id
        ? { ...item, plan_status: status, trial_ends_at: trialEndsAt || null }
        : item
    )))
    setNotice(`${shop.shop_name} updated.`)
  }

  async function logout() {
    setError('')
    try {
      await logoutOwner()
      navigate('/master-control/login', { replace: true })
    } catch (caughtError) {
      setError(caughtError?.message || 'Unable to logout.')
    }
  }

  return (
    <main className="super-admin-dashboard-shell flex h-screen flex-col overflow-hidden bg-canvas">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <CodexLogo compact />
            <div>
              <p className="text-xs font-semibold text-slate-500">THE CODEX / Restricted</p>
              <h1 className="font-heading text-lg font-bold text-obsidian">Master Control</h1>
            </div>
          </div>
          <button type="button" className="btn-secondary px-4" onClick={logout}>Logout</button>
        </div>
      </header>
      <section className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
        {loading ? (
          <p className="rounded-card border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading shops...</p>
        ) : (
          <div className="space-y-5">
          <div className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-card">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="p-4">Shop</th>
                    <th className="p-4">Type</th>
                    <th className="p-4">Workers</th>
                    <th className="p-4">Plan</th>
                    <th className="p-4">Trial / Access</th>
                    <th className="p-4">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shops.map((shop) => (
                    <tr className="border-t border-slate-100" key={shop.id}>
                      <td className="p-4 font-semibold text-obsidian">{shop.shop_name}</td>
                      <td className="p-4 text-slate-600">{shop.business_type}</td>
                      <td className="p-4 tabular-nums">{shop.worker_count}</td>
                      <td className="p-4">
                        <span className={`rounded-full px-2 py-1 text-xs font-bold ${
                          shop.plan_status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : shop.plan_status === 'suspended'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-blue-50 text-blue-700'
                        }`}>{shop.plan_status}</span>
                      </td>
                      <td className="p-4 text-slate-600">{formatDate(shop.trial_ends_at)}</td>
                      <td className="p-4">
                        <div className="flex min-w-52 flex-wrap gap-2">
                          <button type="button" className="grid h-9 w-9 place-items-center rounded-control border border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => updateStatus(shop, 'active', shop.trial_ends_at)} aria-label={`Activate ${shop.shop_name}`} title="Activate"><Icon name="activate" size={18} /></button>
                          <button type="button" className="rounded-control border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700" onClick={() => updateStatus(shop, 'trial', new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString())}>Extend Trial</button>
                          <button type="button" className="rounded-control border border-red-200 px-3 py-2 text-xs font-bold text-red-700" onClick={() => updateStatus(shop, 'suspended', shop.trial_ends_at)}>Suspend</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <RecoveryFactorSettings role="super_admin" />
          </div>
        )}
        </div>
      </section>
      <StatusModal open={Boolean(error)} type="error" title="Unable to update" message={error} onClose={() => setError('')} actionLabel="Try again" />
      <StatusModal open={Boolean(notice)} type="success" title="Update complete" message={notice} onClose={() => setNotice('')} actionLabel="OK" />
    </main>
  )
}
