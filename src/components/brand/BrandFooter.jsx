const currentYear = new Date().getFullYear()

export default function BrandFooter({ className = '' }) {
  const footerClassName = className || 'w-full shrink-0 px-2 py-1 text-center text-[11px] leading-4 text-slate-500 sm:py-4 sm:text-sm sm:leading-relaxed'

  return (
    <footer className={footerClassName}>
      © {currentYear} TallyGo. All rights reserved. Design &amp; Develop By The Codex
    </footer>
  )
}
