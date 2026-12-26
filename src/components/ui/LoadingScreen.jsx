import BrandFooter from '../brand/BrandFooter'
import TallyGoLogo from '../brand/TallyGoLogo'

export default function LoadingScreen({
  title = 'Getting things ready',
  description = 'Loading your attendance, payroll and team data.',
}) {
  return (
    <main className="loading-screen flex min-h-screen flex-col items-center bg-canvas px-4 pt-8 pb-4" aria-busy="true">
      <section className="loading-panel my-auto min-h-[28rem] w-full max-w-md rounded-[28px] border border-white/70 p-5 sm:p-8">
        <div className="mb-5 flex h-12 shrink-0 justify-center sm:mb-6 sm:h-14">
          <TallyGoLogo />
        </div>

        <div className="text-center" role="status" aria-live="polite">
          <span className="loading-spinner mb-4 inline-block" aria-hidden="true" />
          <h1 className="text-base font-bold text-obsidian">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>

        <div className="mt-6 space-y-4" aria-hidden="true">
          {[0, 1].map((item) => (
            <div key={item}>
              <div className="loading-skeleton-line mb-2 h-3 w-1/4 rounded-full" />
              <div className="loading-skeleton-card h-10 rounded-full" />
            </div>
          ))}
          <div className="loading-skeleton-card h-10 rounded-full" />
        </div>
      </section>
      <BrandFooter className="loading-footer" />
    </main>
  )
}
