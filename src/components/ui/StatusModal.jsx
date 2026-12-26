import { useEffect, useId, useRef } from 'react'
import Icon from './Icon'
import ErrorSupportCard from '../support/ErrorSupportCard'

export default function StatusModal({
  open,
  type = 'error',
  title,
  message,
  onClose,
  actionLabel = 'Close',
  onAction,
  errorCode,
  orgName,
  planStatus,
  supportLabel = 'Report Issue',
}) {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const previousFocusRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const titleId = useId()

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return undefined
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    previousFocusRef.current = previousFocus
    document.body.style.overflow = 'hidden'

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = [...(dialogRef.current?.querySelectorAll(
        'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ) || [])].filter((element) => element.getClientRects().length > 0)
      if (!focusable.length) {
        event.preventDefault()
        dialogRef.current?.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !focusable.includes(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !focusable.includes(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus())
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      window.cancelAnimationFrame(frame)
      document.body.style.overflow = previousOverflow
      const previousFocus = previousFocusRef.current
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [open])

  if (!open) return null

  const success = type === 'success'
  const warning = type === 'warning'
  const config = success
    ? { icon: 'check', iconClass: 'bg-emerald-100 text-emerald-700', title: title || 'Success' }
    : warning
      ? { icon: 'clock', iconClass: 'bg-amber-100 text-amber-700', title: title || 'Warning' }
      : { icon: 'close', iconClass: 'bg-red-100 text-red-700', title: title || 'Something went wrong' }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-obsidian/45 backdrop-blur-sm"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close message" onClick={onClose} />
      <div
        ref={dialogRef}
        className="relative flex max-h-[94dvh] w-full max-w-md min-w-0 flex-col overflow-hidden rounded-card border border-slate-200 bg-white shadow-2xl"
        style={{ maxHeight: 'min(94dvh, calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 1.5rem))' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <button
          ref={closeRef}
          type="button"
          className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-obsidian"
          onClick={onClose}
          aria-label="Close"
          title="Close"
        >
          <Icon name="close" size={20} />
        </button>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-5 pt-8 text-center sm:px-6" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
          <div className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${config.iconClass}`}>
            <Icon name={config.icon} size={28} />
          </div>
          <h2 id={titleId} className="mt-4 break-words font-heading text-lg font-bold text-obsidian">{config.title}</h2>
          <p className="mt-2 break-words text-sm leading-6 text-slate-600">{message}</p>
          {type === 'error' && (
            <div className="mt-4 text-left">
              <ErrorSupportCard
                compact
                errorCode={errorCode}
                orgName={orgName}
                planStatus={planStatus}
                reportLabel={supportLabel}
              />
            </div>
          )}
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
