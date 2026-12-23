export default function ConfirmModal({ open, title = 'Confirm action', message, confirmLabel = 'Confirm', confirmDisabled = false, onConfirm, onCancel }) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center bg-obsidian/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Cancel" onClick={onCancel} />
      <div className="relative w-full max-w-sm rounded-card border border-slate-200 bg-white px-6 pb-6 pt-8 text-center shadow-2xl">
        <button type="button" className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-obsidian" onClick={onCancel} aria-label="Cancel" title="Close">
          <span aria-hidden="true" className="text-2xl leading-none">&times;</span>
        </button>
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-100 text-2xl font-bold text-amber-700" aria-hidden="true">!</div>
        <h2 id="confirm-modal-title" className="mt-4 font-heading text-lg font-bold text-obsidian">{title}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" className="btn-secondary w-full px-3" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-primary w-full px-3" onClick={onConfirm} disabled={confirmDisabled}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
