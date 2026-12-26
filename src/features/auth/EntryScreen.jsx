import { useNavigate } from 'react-router-dom'
import CodexLogo from '../../components/brand/CodexLogo'
import BrandFooter from '../../components/brand/BrandFooter'
import Icon from '../../components/ui/Icon'

export default function EntryScreen() {
  const navigate = useNavigate()

  return (
    <main className="flex min-h-screen flex-col items-center bg-canvas px-4 pt-6 pb-4 sm:pt-10">
      <section className="my-auto w-full max-w-md rounded-card border border-slate-200 bg-white p-5 text-center shadow-card sm:p-8">
        <div className="mb-6 flex h-20 justify-center"><CodexLogo large /></div>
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
      <BrandFooter />
    </main>
  )
}
