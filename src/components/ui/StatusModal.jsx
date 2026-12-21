import { useEffect } from 'react'
import Icon from './Icon'

export default function StatusModal({ open, type = 'error', title, message, onClose, actionLabel = 'Close', onAction }) {
  useEffect(() => {
    if (!open) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const success = type === 'success'
  const warning = type === 'warning'
  const config = success
    ? { icon: 'check', iconClass: 'bg-emerald-100 text-emerald-700', title: title || 'Success' }
    : warning
      ? { icon: 'clock', iconClass: 'bg-amber-100 text-amber-700', title: title || 'Warning' }
      : { icon: 'close', iconClass: 'bg-red-100 text-red-700', title: title || 'Something went wrong' }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-obsidian/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="status-modal-title">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close message" onClick={onClose} />
      <div className="relative w-full max-w-sm overflow-hidden rounded-card border border-slate-200 bg-white shadow-2xl">
        <button
          type="button"
          className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-obsidian"
          onClick={onClose}
          aria-label="Close"
          title="Close"
        >
          <Icon name="close" size={20} />
        </button>
        <div className="px-6 pb-6 pt-8 text-center">
          <div className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${config.iconClass}`}>
            <Icon name={config.icon} size={28} />
          </div>
          <h2 id="status-modal-title" className="mt-4 font-heading text-lg font-bold text-obsidian">{config.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
          <button
            type="button"
            className={`mt-6 min-h-11 w-full rounded-control px-5 text-sm font-bold ${success ? 'bg-emerald-600 text-white hover:bg-emerald-700' : warning ? 'bg-amber-500 text-white hover:bg-amber-600' : 'btn-primary'}`}
            onClick={onAction || onClose}
          >
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
