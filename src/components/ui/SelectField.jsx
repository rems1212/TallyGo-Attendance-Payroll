import { Children, isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon'

export default function SelectField({
  value,
  onChange,
  children,
  className = 'field-input',
  disabled = false,
  required = false,
  id,
  'aria-label': ariaLabel,
}) {
  const [open, setOpen] = useState(false)
  const [openUp, setOpenUp] = useState(false)
  const [listboxMaxHeight, setListboxMaxHeight] = useState(256)
  const rootRef = useRef(null)
  const options = useMemo(() => Children.toArray(children)
    .filter((child) => isValidElement(child) && child.type === 'option')
    .map((option) => ({
      value: String(option.props.value ?? option.props.children ?? ''),
      label: option.props.children,
      disabled: Boolean(option.props.disabled),
    })), [children])
  const selected = options.find((option) => option.value === String(value ?? '')) || options[0]

  useEffect(() => {
    function close(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return

    const root = rootRef.current
    const listbox = root.querySelector('[role="listbox"]')
    if (!listbox) return

    const scrollAncestors = []
    for (let ancestor = root.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = window.getComputedStyle(ancestor)
      if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY)) {
        scrollAncestors.push(ancestor)
      }
    }

    function updatePlacement() {
      let boundaryTop = 0
      let boundaryBottom = window.innerHeight
      for (let ancestor = root.parentElement; ancestor; ancestor = ancestor.parentElement) {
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

      const rootBounds = root.getBoundingClientRect()
      if (rootBounds.top < boundaryTop || rootBounds.bottom > boundaryBottom) {
        setOpen(false)
        return
      }
      const listHeight = listbox.scrollHeight
      const spaceBelow = Math.max(0, boundaryBottom - rootBounds.bottom - 8)
      const spaceAbove = Math.max(0, rootBounds.top - boundaryTop - 8)
      const shouldOpenUp = listHeight > spaceBelow && spaceAbove > spaceBelow
      const availableHeight = shouldOpenUp ? spaceAbove : spaceBelow
      setOpenUp(shouldOpenUp)
      setListboxMaxHeight(Math.min(256, Math.floor(availableHeight)))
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
  }, [open, options.length, setOpen])

  function choose(option) {
    if (option.disabled) return
    onChange?.({ target: { value: option.value } })
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        type="button"
        id={id}
        className={`${className} flex items-center justify-between gap-3 text-left disabled:cursor-not-allowed disabled:opacity-55`}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false)
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label || 'Select an option'}</span>
        <Icon name="chevronDown" size={17} className={`shrink-0 text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div style={{ maxHeight: `${listboxMaxHeight}px` }} className={`absolute inset-x-0 z-[80] max-h-64 overflow-y-auto rounded-card border border-white/70 bg-[var(--neu-surface)] p-2 shadow-[8px_8px_18px_rgba(158,170,188,0.65),-8px_-8px_18px_#fff] ${openUp ? 'bottom-full mb-2' : 'top-full mt-2'}`} role="listbox" aria-label={ariaLabel || 'Options'}>
          {options.map((option) => {
            const isSelected = option.value === selected?.value
            return (
              <button
                type="button"
                key={option.value}
                role="option"
                aria-selected={isSelected}
                disabled={option.disabled}
                onClick={() => choose(option)}
                className={`mb-1 flex min-h-10 w-full items-center justify-between gap-3 rounded-control px-3 text-left text-sm transition last:mb-0 disabled:cursor-not-allowed disabled:opacity-50 ${isSelected ? 'bg-cobalt/10 font-semibold text-cobalt' : 'text-slate-700 hover:bg-white/70 hover:text-obsidian'}`}
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {isSelected && <Icon name="check" size={16} className="shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
      {required && <input type="text" tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute h-px w-px opacity-0" value={value ?? ''} onChange={() => {}} required />}
    </div>
  )
}
