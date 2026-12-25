import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon'
import SelectField from './SelectField'
import { getIndiaDate } from '../../utils/date'

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const longMonthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function usePopoverPlacement(open, rootRef, popoverRef, setOpen) {
  const [openAbove, setOpenAbove] = useState(false)
  const [popoverMaxHeight, setPopoverMaxHeight] = useState(0)
  const [popoverConstrained, setPopoverConstrained] = useState(false)
  const [horizontalOffset, setHorizontalOffset] = useState(0)

  useLayoutEffect(() => {
    if (!open || !rootRef.current || !popoverRef.current) return

    const scrollAncestors = []
    for (let ancestor = rootRef.current.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = window.getComputedStyle(ancestor)
      if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY)) {
        scrollAncestors.push(ancestor)
      }
    }

    function updatePlacement() {
      let boundaryTop = 0
      let boundaryBottom = window.innerHeight
      for (let ancestor = rootRef.current.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor)
        if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY)) {
          const bounds = ancestor.getBoundingClientRect()
          boundaryTop = Math.max(boundaryTop, bounds.top)
          boundaryBottom = Math.min(boundaryBottom, bounds.bottom)
        }
      }
      const stickyHeader = document.querySelector('.owner-dashboard-header')
      if (stickyHeader && window.getComputedStyle(stickyHeader).display !== 'none') {
        const bounds = stickyHeader.getBoundingClientRect()
        if (bounds.bottom > boundaryTop && bounds.top < boundaryBottom) {
          boundaryTop = Math.max(boundaryTop, bounds.bottom)
        }
      }
      for (const mobileNav of document.querySelectorAll('nav[aria-label="Mobile navigation"], nav[aria-label="Worker dashboard"]')) {
        if (window.getComputedStyle(mobileNav).display !== 'none') {
          boundaryBottom = Math.min(boundaryBottom, mobileNav.getBoundingClientRect().top)
        }
      }

      const rootBounds = rootRef.current.getBoundingClientRect()
      if (rootBounds.top < boundaryTop || rootBounds.bottom > boundaryBottom) {
        setOpen(false)
        return
      }
      const popoverHeight = popoverRef.current.scrollHeight
      const popoverWidth = popoverRef.current.getBoundingClientRect().width
      const spaceBelow = Math.max(0, boundaryBottom - rootBounds.bottom - 8)
      const spaceAbove = Math.max(0, rootBounds.top - boundaryTop - 8)
      const shouldOpenAbove = popoverHeight > spaceBelow && spaceAbove > spaceBelow
      const availableHeight = shouldOpenAbove ? spaceAbove : spaceBelow
      setOpenAbove(shouldOpenAbove)
      setPopoverMaxHeight(Math.floor(availableHeight))
      setPopoverConstrained(popoverHeight > availableHeight)
      if (window.matchMedia('(max-width: 1023px)').matches) {
        const viewportWidth = document.documentElement.clientWidth
        const left = Math.min(Math.max(rootBounds.left, 8), Math.max(8, viewportWidth - popoverWidth - 8))
        setHorizontalOffset(left - rootBounds.left)
      } else {
        setHorizontalOffset(0)
      }
    }

    updatePlacement()
    window.addEventListener('resize', updatePlacement)
    window.addEventListener('scroll', updatePlacement, true)
    scrollAncestors.forEach((ancestor) => ancestor.addEventListener('scroll', updatePlacement))
    return () => {
      window.removeEventListener('resize', updatePlacement)
      window.removeEventListener('scroll', updatePlacement, true)
      scrollAncestors.forEach((ancestor) => ancestor.removeEventListener('scroll', updatePlacement))
    }
  }, [open, rootRef, popoverRef, setOpen])

  return { openAbove, popoverGap: 8, popoverMaxHeight, popoverConstrained, horizontalOffset }
}

function monthLabel(value) {
  if (!value) return 'Select month'
  const [year, month] = value.split('-').map(Number)
  return `${longMonthNames[month - 1]} ${year}`
}

function dateLabel(value) {
  if (!value) return 'Select date'
  const [year, month, day] = value.split('-').map(Number)
  return `${String(day).padStart(2, '0')} ${monthNames[month - 1]} ${year}`
}

export function MonthPicker({ value, max, min, onChange, label = 'Month', className = '' }) {
  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(Number((value || max || getIndiaDate().slice(0, 7)).slice(0, 4)))
  const rootRef = useRef(null)
  const popoverRef = useRef(null)
  const { openAbove, popoverGap, popoverMaxHeight, horizontalOffset } = usePopoverPlacement(open, rootRef, popoverRef, setOpen)

  useEffect(() => {
    function close(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const maxYear = max ? Number(max.slice(0, 4)) : null
  const minYear = min ? Number(min.slice(0, 4)) : null

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <span className="field-label mb-2">{label}</span>}
      <button type="button" className="field-input flex items-center justify-between gap-2 text-left" onClick={() => setOpen((current) => !current)} aria-label={label ? `${label}: ${monthLabel(value)}` : monthLabel(value)} aria-expanded={open}>
        <span className="min-w-0 truncate">{monthLabel(value)}</span><Icon name="calendar" size={18} className="shrink-0" />
      </button>
      {open && (
        <div ref={popoverRef} style={{ '--calendar-popover-gap': `${popoverGap}px`, '--calendar-horizontal-offset': `${horizontalOffset}px`, '--calendar-max-height': `${popoverMaxHeight}px` }} className={`calendar-popover rounded-card border border-slate-200 bg-white p-3 shadow-2xl sm:p-4 ${openAbove ? 'calendar-popover-above' : ''}`}>
          <div className="mb-3 flex items-center justify-between">
            <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100" onClick={() => setViewYear((year) => year - 1)} disabled={minYear !== null && viewYear <= minYear} aria-label="Previous year">‹</button>
            <strong className="text-sm text-obsidian">{viewYear}</strong>
            <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100" onClick={() => setViewYear((year) => year + 1)} disabled={maxYear !== null && viewYear >= maxYear} aria-label="Next year">›</button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: 12 }, (_, index) => {
              const month = String(index + 1).padStart(2, '0')
              const monthValue = `${viewYear}-${month}`
              const disabled = (max && monthValue > max) || (min && monthValue < min)
              const selected = value === monthValue
              return (
                <button type="button" key={monthValue} disabled={disabled} onClick={() => { onChange(monthValue); setOpen(false) }}
                  className={`min-h-10 rounded-control text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-35 ${selected ? 'blue-action-state bg-cobalt text-white hover:bg-black hover:text-white focus-visible:bg-black focus-visible:text-white active:bg-black active:text-white' : 'bg-slate-50 text-slate-700 hover:bg-cobalt/10 hover:text-cobalt'}`}>
                  {new Date(viewYear, index, 1).toLocaleString('en-IN', { month: 'short' })}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function DatePicker({ value, max, min, onChange, label = 'Date', className = '', required = false }) {
  const [open, setOpen] = useState(false)
  const initial = value || max || getIndiaDate()
  const [view, setView] = useState(initial.slice(0, 7))
  const rootRef = useRef(null)
  const popoverRef = useRef(null)
  const { openAbove, popoverGap, popoverMaxHeight, horizontalOffset } = usePopoverPlacement(open, rootRef, popoverRef, setOpen)

  useEffect(() => {
    function close(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const [year, month] = view.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1).getDay()
  const daysInMonth = new Date(year, month, 0).getDate()
  const changeMonth = (offset) => {
    const date = new Date(year, month - 1 + offset, 1)
    setView(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`)
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <span className="field-label mb-2">{label}</span>}
      <button type="button" className="field-input flex items-center justify-between gap-2 text-left" onClick={() => setOpen((current) => !current)} aria-label={label ? `${label}: ${dateLabel(value)}` : dateLabel(value)} aria-expanded={open}>
        <span className="min-w-0 truncate">{dateLabel(value)}</span><Icon name="calendar" size={18} className="shrink-0" />
      </button>
      {open && (
        <div ref={popoverRef} style={{ '--calendar-popover-gap': `${popoverGap}px`, '--calendar-horizontal-offset': `${horizontalOffset}px`, '--calendar-max-height': `${popoverMaxHeight}px` }} className={`calendar-popover rounded-card border border-slate-200 bg-white p-3 shadow-2xl sm:p-4 ${openAbove ? 'calendar-popover-above' : ''}`}>
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100" onClick={() => changeMonth(-1)} aria-label="Previous month">‹</button>
            <strong className="text-sm text-obsidian">{new Date(year, month - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' })}</strong>
            <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100" onClick={() => changeMonth(1)} aria-label="Next month" disabled={Boolean(max && view >= max.slice(0, 7))}>›</button>
          </div>
          <div className="grid grid-cols-7 gap-x-1 gap-y-0 text-center">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day} className="py-1 text-[11px] font-bold uppercase text-slate-400">{day}</span>)}
            {Array.from({ length: firstDay }, (_, index) => <span key={`blank-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1
              const dateValue = `${view}-${String(day).padStart(2, '0')}`
              const disabled = (max && dateValue > max) || (min && dateValue < min)
              const selected = value === dateValue
              return (
                <button type="button" key={dateValue} disabled={disabled} onClick={() => { onChange(dateValue); setOpen(false) }}
                  className={`grid h-8 w-8 place-items-center rounded-full text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-30 ${selected ? 'blue-action-state bg-cobalt text-white hover:bg-black hover:text-white focus-visible:bg-black focus-visible:text-white active:bg-black active:text-white' : 'text-slate-700 hover:bg-cobalt/10 hover:text-cobalt'}`}>
                  {day}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {required && <input type="hidden" value={value} required />}
    </div>
  )
}

function timeParts(value) {
  const [hours, minutes] = (value || '09:00').split(':').map(Number)
  return {
    hour: hours % 12 || 12,
    minute: minutes,
    period: hours >= 12 ? 'PM' : 'AM',
  }
}

function toTimeValue({ hour, minute, period }) {
  const hours = (hour % 12) + (period === 'PM' ? 12 : 0)
  return `${String(hours).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function displayTime(value) {
  if (!value) return 'Select time'
  const parts = timeParts(value)
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')} ${parts.period}`
}

function editableTimeParts(value) {
  if (!value) return { hour: '', minute: '', period: 'AM' }
  const parts = timeParts(value)
  return {
    hour: String(parts.hour),
    minute: String(parts.minute).padStart(2, '0'),
    period: parts.period,
  }
}

export function TimePicker({ value, onChange, label = 'Time', className = '', required = false }) {
  const [draft, setDraft] = useState(() => editableTimeParts(value))
  const lastValueRef = useRef(value)
  const hasTimeInput = Boolean(draft.hour || draft.minute)
  const validHour = /^(0?[1-9]|1[0-2])$/.test(draft.hour)
  const validMinute = /^(0?[0-9]|[1-5][0-9])$/.test(draft.minute)

  useEffect(() => {
    if (value === lastValueRef.current) return
    lastValueRef.current = value
    setDraft(editableTimeParts(value))
  }, [value])

  function updateTime(part, rawValue) {
    const nextDraft = {
      ...draft,
      [part]: part === 'period' ? rawValue : rawValue.replace(/\D/g, '').slice(0, 2),
    }
    setDraft(nextDraft)

    if (!nextDraft.hour && !nextDraft.minute) {
      lastValueRef.current = ''
      onChange('')
      return
    }

    if (/^(0?[1-9]|1[0-2])$/.test(nextDraft.hour) && /^(0?[0-9]|[1-5][0-9])$/.test(nextDraft.minute)) {
      const nextValue = toTimeValue({
        hour: Number(nextDraft.hour),
        minute: Number(nextDraft.minute),
        period: nextDraft.period,
      })
      lastValueRef.current = nextValue
      onChange(nextValue)
    }
  }

  return (
    <div className={`min-w-0 ${className}`}>
      {label && <span className="field-label mb-2">{label}</span>}
      <div className="flex min-w-0 items-center gap-1.5">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={2}
          pattern="(0?[1-9]|1[0-2])"
          aria-label={`${label} hour`}
          aria-invalid={hasTimeInput && !validHour}
          placeholder="hh"
          value={draft.hour}
          onChange={(event) => updateTime('hour', event.target.value)}
          className="field-input mt-0 w-12 min-w-0 px-1 text-center"
          required={required || hasTimeInput}
        />
        <span aria-hidden="true" className="font-semibold text-slate-500">:</span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={2}
          pattern="(0?[0-9]|[1-5][0-9])"
          aria-label={`${label} minutes`}
          aria-invalid={hasTimeInput && !validMinute}
          placeholder="mm"
          value={draft.minute}
          onChange={(event) => updateTime('minute', event.target.value)}
          className="field-input mt-0 w-12 min-w-0 px-1 text-center"
          required={required || hasTimeInput}
        />
        <div className="min-w-0 flex-1">
          <SelectField
            aria-label={`${label} AM or PM`}
            value={draft.period}
            onChange={(event) => updateTime('period', event.target.value)}
            className="field-input mt-0 w-full px-2"
          >
            <option value="AM">AM</option>
            <option value="PM">PM</option>
          </SelectField>
        </div>
      </div>
      {hasTimeInput && (!validHour || !validMinute) && (
        <p role="alert" className="mt-1 text-xs text-red-600">Enter an hour from 1–12 and minutes from 0–59.</p>
      )}
    </div>
  )
}

export function DateTimePicker({ value, baseDate, onChange, label, className = '' }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ date: '', time: '' })
  const rootRef = useRef(null)
  const popoverRef = useRef(null)
  const { openAbove, popoverGap, popoverMaxHeight, popoverConstrained, horizontalOffset } = usePopoverPlacement(open, rootRef, popoverRef, setOpen)

  useEffect(() => {
    function close(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  function changeDate(nextDate) {
    setDraft((current) => ({ ...current, date: nextDate }))
    if (draft.time) onChange(`${nextDate}T${draft.time}`)
  }

  function changeTime(nextTime) {
    setDraft((current) => ({ ...current, time: nextTime }))
    if (!nextTime) {
      onChange('')
      return
    }
    const date = draft.date || baseDate
    if (date) onChange(`${date}T${nextTime}`)
  }

  const displayDate = open ? draft.date : value?.slice(0, 10) || ''
  const displayTimeValue = open ? draft.time : value?.slice(11, 16) || ''
  const displayValue = displayDate
    ? `${dateLabel(displayDate)}${displayTimeValue ? ` · ${displayTime(displayTimeValue)}` : ' · Select time'}`
    : 'Select date and time'

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <span className="field-label mb-2">{label}</span>}
      <button type="button" className="field-input flex items-center justify-between gap-2 text-left" onClick={() => {
        if (!open) setDraft({ date: value?.slice(0, 10) || baseDate || '', time: value?.slice(11, 16) || '' })
        setOpen((current) => !current)
      }} aria-expanded={open}>
        <span className="truncate">{displayValue}</span><Icon name="calendar" size={18} />
      </button>
      {open && (
        <div ref={popoverRef} style={{ '--calendar-popover-gap': `${popoverGap}px`, '--calendar-horizontal-offset': `${horizontalOffset}px`, '--calendar-max-height': `${popoverMaxHeight}px` }} className={`calendar-popover calendar-popover-wide date-time-popover rounded-card border border-slate-200 bg-white p-3 shadow-2xl sm:p-4 ${popoverConstrained ? 'date-time-popover-constrained' : ''} ${openAbove ? 'calendar-popover-above' : ''}`}>
          <DatePicker label="Date" value={draft.date || baseDate || ''} onChange={changeDate} />
          <TimePicker className="mt-4" label="Time" value={draft.time} onChange={changeTime} />
          <button type="button" className="btn-secondary mt-4 min-h-9 w-full px-3 py-1 text-xs" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
    </div>
  )
}
