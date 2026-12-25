import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import Icon from '../../components/ui/Icon'

export default function EntryScreen() {
  const navigate = useNavigate()

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-card border border-slate-200 bg-white p-5 text-center shadow-card sm:p-8">
        <div className="mb-6 flex h-10 justify-center"><CodexLogo compact /></div>
        <h1 className="font-heading text-[22px] font-bold text-obsidian">Welcome to TallyGo</h1>
        <p className="mt-2 text-sm text-slate-600">Choose how you want to continue</p>
        <div className="mt-7 grid gap-3">
          <button className="btn-primary" onClick={() => navigate('/owner/login')}>
            <Icon name="store" />
            Owner / Manager Login
          </button>
          <button className="btn-secondary" onClick={() => navigate('/staff/login')}>
            <Icon name="camera" />
            Staff Attendance & Portal
          </button>
        </div>
      </section>
    </main>
  )
}
