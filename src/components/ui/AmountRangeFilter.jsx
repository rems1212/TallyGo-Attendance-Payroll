export default function AmountRangeFilter({ minimum, maximum, onMinimumChange, onMaximumChange, className = '' }) {
  return (
    <div className={`grid grid-cols-2 gap-3 ${className}`}>
      <label className="field-label min-w-0">
        Min amount
        <input
          className="field-input"
          type="number"
          step="0.01"
          inputMode="decimal"
          value={minimum}
          onChange={(event) => onMinimumChange(event.target.value)}
          placeholder="Any"
          aria-label="Minimum amount"
        />
      </label>
      <label className="field-label min-w-0">
        Max amount
        <input
          className="field-input"
          type="number"
          step="0.01"
          inputMode="decimal"
          value={maximum}
          onChange={(event) => onMaximumChange(event.target.value)}
          placeholder="Any"
          aria-label="Maximum amount"
        />
      </label>
    </div>
  )
}
