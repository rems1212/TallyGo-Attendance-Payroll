import { useEffect, useId, useRef } from 'react'
import Icon from '../ui/Icon'

export default function SupportDialog({ open, onClose, title, onBack, children }) {
  const dialogRef = useRef(null)
  const titleRef = useRef(null)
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
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      } else if (!focusable.includes(document.activeElement)) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const frame = window.requestAnimationFrame(() => {
      const focusTarget = titleRef.current || closeRef.current
      focusTarget?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open, title])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center bg-obsidian/60 backdrop-blur-sm"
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
      <section
        ref={dialogRef}
        className="flex max-h-[85dvh] w-full max-w-xl min-w-0 flex-col overflow-hidden rounded-card border border-slate-200 bg-white text-obsidian shadow-2xl"
        style={{ maxHeight: 'min(85dvh, calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 1.5rem))' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            {onBack && (
              <button
                type="button"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-control border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
                onClick={onBack}
                aria-label="Back to Support Hub"
                title="Back to Support Hub"
              >
                <Icon name="previous" size={18} />
              </button>
            )}
            <h2 ref={titleRef} id={titleId} className="min-w-0 break-words font-heading text-lg font-bold sm:text-xl" tabIndex={-1}>
              {title}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-control border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
            onClick={onClose}
            aria-label="Close support"
            title="Close support"
          >
            <Icon name="close" size={19} />
          </button>
        </header>
        <div
          className="min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          {children}
        </div>
      </section>
    </div>
  )
}
