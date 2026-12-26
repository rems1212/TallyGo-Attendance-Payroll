import Icon from '../ui/Icon'

export default function SupportHubTrigger({ onClick, label = 'Report Technical Error', className = '', opensDialog = true }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-10 max-w-full items-center justify-center gap-2 rounded-control border border-blue-200 bg-white px-3 py-2 text-left text-xs font-bold text-blue-900 shadow-sm transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt sm:text-sm ${className}`}
      onClick={onClick}
      aria-haspopup={opensDialog ? 'dialog' : undefined}
    >
      <Icon name="help" size={17} />
      <span className="break-words">{label}</span>
    </button>
  )
}
