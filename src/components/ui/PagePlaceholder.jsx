export default function PagePlaceholder({ title, description }) {
  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-8">
      <section className="mx-auto max-w-3xl rounded-card border border-slate-200 bg-white p-6 shadow-card sm:p-8">
        <h1 className="font-heading text-[22px] font-bold text-obsidian sm:text-[26px]">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">{description}</p>
      </section>
    </main>
  )
}
