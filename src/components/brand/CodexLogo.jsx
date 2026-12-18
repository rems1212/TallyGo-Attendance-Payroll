export default function CodexLogo({ compact = false }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}codex-logo.png`}
      alt="THE CODEX - BORN TO BUILD"
      className={compact ? 'h-10 w-auto max-w-full object-contain' : 'h-16 w-auto max-w-full object-contain'}
    />
  )
}
