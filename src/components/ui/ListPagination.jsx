import Icon from './Icon'

export default function ListPagination({ page, pageSize, total, onPageChange, label = 'items' }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const currentPage = Math.min(totalPages, Math.max(1, page))
  const firstItem = total === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const lastItem = Math.min(currentPage * pageSize, total)

  return (
    <nav className="flex flex-col gap-3 border-t border-slate-100 px-3 pb-2 pt-4 sm:flex-row sm:items-center sm:justify-between" aria-label={`${label} pagination`}>
      <p className="text-xs text-slate-500">
        Showing {firstItem}–{lastItem} of {total} {label}
      </p>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <button
          type="button"
          className="btn-secondary h-8 w-8 min-h-8 justify-center px-0"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label="Previous page"
          title="Previous"
        >
          <Icon name="previous" size={16} />
        </button>
        <span className="whitespace-nowrap text-xs font-semibold text-slate-600">Page {currentPage} of {totalPages}</span>
        <button
          type="button"
          className="btn-secondary h-8 w-8 min-h-8 justify-center px-0"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          aria-label="Next page"
          title="Next"
        >
          <Icon name="next" size={16} />
        </button>
      </div>
    </nav>
  )
}
