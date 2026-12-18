import Icon from './Icon'

const currentYear = new Date().getFullYear()

export default function LoadingScreen({
  title = 'Getting things ready',
  description = 'Loading your attendance, payroll and team data.',
}) {
  return (
    <main className="loading-screen flex min-h-screen items-center justify-center bg-canvas px-4 py-8" aria-busy="true">
      <section className="loading-panel w-full max-w-md rounded-[28px] border border-white/70 p-6 sm:p-8">
        <div className="mb-8 flex items-center justify-center gap-3">
          <div className="loading-brand-mark grid h-14 w-14 place-items-center rounded-2xl bg-cobalt/10 text-cobalt shadow-lg shadow-cobalt/10">
            <Icon name="calculator" size={28} />
          </div>
          <div>
            <p className="font-heading text-lg font-bold tracking-tight text-obsidian sm:text-xl">TallyGo</p>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-obsidian">Attendance &amp; Payroll</p>
            <p className="mt-1 text-center text-[11px] font-medium leading-4 text-obsidian">
              Design &amp; Develop by The Codex - Born To Build {currentYear}
            </p>
          </div>
        </div>

        <div className="text-center" role="status" aria-live="polite">
          <span className="loading-spinner mb-4 inline-block" aria-hidden="true" />
          <h1 className="text-base font-bold text-obsidian">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>

        <div className="mt-8 space-y-3" aria-hidden="true">
          <div className="grid grid-cols-3 gap-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="loading-skeleton-card rounded-xl border border-white/70 p-3">
                <div className="loading-skeleton-line h-2 w-1/2 rounded-full" />
                <div className="loading-skeleton-line mt-3 h-4 w-3/4 rounded-full" />
              </div>
            ))}
          </div>
          <div className="loading-skeleton-card rounded-xl border border-white/70 p-4">
            <div className="loading-skeleton-line h-2 w-1/3 rounded-full" />
            <div className="mt-4 space-y-2">
              <div className="loading-skeleton-line h-2 w-full rounded-full" />
              <div className="loading-skeleton-line h-2 w-5/6 rounded-full" />
              <div className="loading-skeleton-line h-2 w-2/3 rounded-full" />
            </div>
          </div>
        </div>
      </section>
      <footer className="loading-footer">
        All Rights Reserved @{currentYear} - The Codex Born To Build
      </footer>
    </main>
  )
}
