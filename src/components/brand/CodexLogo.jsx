export default function CodexLogo({ compact = false, large = false }) {
  const dimensions = large ? 'h-20 w-48' : compact ? 'h-10 w-[88px]' : 'h-16 w-[141px]'

  return (
    <img
      src={`${import.meta.env.BASE_URL}codex-logo.png`}
      alt="THE CODEX - BORN TO BUILD"
      width="643"
      height="291"
      className={`block ${dimensions} max-w-full shrink-0 object-contain`}
    />
  )
}
