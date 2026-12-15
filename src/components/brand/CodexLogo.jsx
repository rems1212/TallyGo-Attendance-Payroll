export default function CodexLogo({ compact = false }) {
  return (
    <img
      src="/codex-logo.png"
      alt="THE CODEX - BORN TO BUILD"
      className={compact ? 'h-10 w-auto max-w-[190px] object-contain' : 'h-16 w-auto max-w-[230px] object-contain'}
    />
  )
}
