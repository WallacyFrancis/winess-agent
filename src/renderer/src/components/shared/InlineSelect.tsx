import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

export interface InlineSelectOption {
  value: string
  label: string
  group?: string
  description?: string
  descriptionMono?: boolean
  disabled?: boolean
  icon?: React.ReactNode
}

export interface InlineSelectProps {
  value: string
  options: InlineSelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  ariaLabel?: string
  id?: string
  disabled?: boolean
  className?: string
  menuClassName?: string
  align?: 'left' | 'right'
  variant?: 'ghost' | 'field'
  renderValue?: (selected: InlineSelectOption | undefined) => React.ReactNode
}

export const InlineSelect: React.FC<InlineSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Selecionar…',
  ariaLabel,
  id,
  disabled = false,
  className = '',
  menuClassName = '',
  align = 'left',
  variant = 'ghost',
  renderValue
}) => {
  const listboxId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Array<HTMLDivElement | null>>([])

  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState<number>(-1)
  const [menuPos, setMenuPos] = useState<{
    top: number
    left: number
    minWidth: number
    ready: boolean
  }>({ top: 0, left: 0, minWidth: 160, ready: false })

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  )

  const enabledIndices = useMemo(
    () =>
      options
        .map((opt, idx) => (opt.disabled ? -1 : idx))
        .filter((idx) => idx !== -1),
    [options]
  )

  const findInitialActiveIndex = useCallback((): number => {
    const selectedIdx = options.findIndex((opt) => opt.value === value && !opt.disabled)
    if (selectedIdx !== -1) return selectedIdx
    return enabledIndices[0] ?? -1
  }, [options, value, enabledIndices])

  const closeMenu = useCallback((returnFocus = false): void => {
    setOpen(false)
    setActiveIndex(-1)
    if (returnFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus()
      })
    }
  }, [])

  const openMenu = useCallback(
    (initialIdx?: number): void => {
      if (disabled || options.length === 0) return
      setOpen(true)
      setActiveIndex(initialIdx !== undefined ? initialIdx : findInitialActiveIndex())
    },
    [disabled, options.length, findInitialActiveIndex]
  )

  const commitOption = useCallback(
    (idx: number): void => {
      const opt = options[idx]
      if (!opt || opt.disabled) return
      if (opt.value !== value) {
        onChange(opt.value)
      }
      closeMenu(true)
    },
    [options, value, onChange, closeMenu]
  )

  const moveActive = useCallback(
    (direction: 1 | -1): void => {
      if (enabledIndices.length === 0) return
      const currentPos = enabledIndices.indexOf(activeIndex)
      if (currentPos === -1) {
        setActiveIndex(direction === 1 ? enabledIndices[0] : enabledIndices[enabledIndices.length - 1])
        return
      }
      const nextPos = (currentPos + direction + enabledIndices.length) % enabledIndices.length
      setActiveIndex(enabledIndices[nextPos])
    },
    [enabledIndices, activeIndex]
  )

  // Compute portal menu position relative to trigger and viewport
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return

    const updatePosition = (): void => {
      const triggerEl = triggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const menuEl = menuRef.current
      const minWidth = Math.max(Math.round(rect.width), 160)
      const measuredWidth = menuEl ? Math.max(menuEl.offsetWidth, minWidth) : minWidth
      const measuredHeight = menuEl ? Math.min(menuEl.scrollHeight + 8, 268) : 220

      const spaceBelow = window.innerHeight - rect.bottom - 8
      const spaceAbove = rect.top - 8
      const openUpward = spaceBelow < measuredHeight && spaceAbove > spaceBelow

      let top = openUpward ? rect.top - measuredHeight - 4 : rect.bottom + 4
      top = Math.max(8, Math.min(top, window.innerHeight - measuredHeight - 8))

      let left = align === 'right' ? rect.right - measuredWidth : rect.left
      if (left + measuredWidth > window.innerWidth - 8) {
        left = window.innerWidth - measuredWidth - 8
      }
      left = Math.max(8, left)

      setMenuPos({ top, left, minWidth, ready: true })
    }

    updatePosition()
    const rafId = requestAnimationFrame(updatePosition)
    return () => cancelAnimationFrame(rafId)
  }, [open, align, options.length])

  // Scroll active option into view during keyboard navigation
  useEffect(() => {
    if (!open || activeIndex < 0) return
    const el = optionRefs.current[activeIndex]
    el?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  // Outside click, Escape (capture so parent modals/drawers don't close), resize, external scroll
  useEffect(() => {
    if (!open) return

    const handleMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      closeMenu(false)
    }

    const handleCaptureKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeMenu(true)
      }
    }

    const handleResize = (): void => {
      closeMenu(false)
    }

    const handleScroll = (e: Event): void => {
      const target = e.target as Node | null
      if (target && menuRef.current?.contains(target)) {
        return
      }
      closeMenu(false)
    }

    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleCaptureKeyDown, true)
    window.addEventListener('resize', handleResize)
    window.addEventListener('scroll', handleScroll, true)

    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleCaptureKeyDown, true)
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [open, closeMenu])

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) return

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (!open) {
          openMenu()
        } else {
          moveActive(1)
        }
        break
      case 'ArrowUp':
        e.preventDefault()
        if (!open) {
          openMenu(enabledIndices[enabledIndices.length - 1] ?? -1)
        } else {
          moveActive(-1)
        }
        break
      case 'Home':
        if (open) {
          e.preventDefault()
          if (enabledIndices.length > 0) setActiveIndex(enabledIndices[0])
        }
        break
      case 'End':
        if (open) {
          e.preventDefault()
          if (enabledIndices.length > 0) {
            setActiveIndex(enabledIndices[enabledIndices.length - 1])
          }
        }
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (!open) {
          openMenu()
        } else if (activeIndex >= 0) {
          commitOption(activeIndex)
        }
        break
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          closeMenu(true)
        }
        break
      case 'Tab':
        if (open) {
          closeMenu(false)
        }
        break
    }
  }

  const activeOptionId = open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (open) {
            closeMenu(false)
          } else {
            openMenu()
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center gap-[5px] text-[12.5px] leading-none transition-colors select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
          variant === 'field'
            ? `justify-between h-[30px] px-[10px] rounded-[8px] bg-[var(--field)] border ${
                disabled
                  ? 'opacity-50 cursor-not-allowed text-[var(--muted)] border-[var(--fieldline)]'
                  : open
                    ? 'border-[var(--accent)] text-[var(--text)] cursor-pointer'
                    : 'border-[var(--fieldline)] hover:border-[var(--faint)] text-[var(--text)] cursor-pointer'
              }`
            : `h-[26px] px-[8px] rounded-[6px] border-0 ${
                disabled
                  ? 'opacity-50 cursor-not-allowed text-[var(--muted)]'
                  : open
                    ? 'bg-[var(--sel)] text-[var(--text)] cursor-pointer'
                    : 'bg-transparent hover:bg-[var(--hover)] text-[var(--text)] cursor-pointer'
              }`
        } ${className}`}
      >
        <span className="truncate min-w-0 flex items-center gap-[5px]">
          {renderValue ? (
            renderValue(selectedOption)
          ) : selectedOption ? (
            <>
              {selectedOption.icon && <span className="shrink-0">{selectedOption.icon}</span>}
              <span className="truncate">{selectedOption.label}</span>
            </>
          ) : (
            <span className="text-[var(--faint)] truncate">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-[12px] h-[12px] text-[var(--faint)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--muted)]' : ''
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              minWidth: menuPos.minWidth,
              visibility: menuPos.ready ? 'visible' : 'hidden'
            }}
            className={`fixed z-[120] max-w-[340px] max-h-[260px] overflow-y-auto p-1 bg-[var(--menu)] border border-[var(--menuline)] rounded-[9px] shadow-winess-menu select-none text-[var(--text)] flex flex-col gap-[1px] ${menuClassName}`}
          >
            {options.map((opt, idx) => {
              const prevGroup = idx > 0 ? options[idx - 1].group : undefined
              const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup)
              const isSelected = opt.value === value
              const isActive = idx === activeIndex

              return (
                <React.Fragment key={`${opt.value}-${idx}`}>
                  {showGroupHeader && (
                    <div
                      role="presentation"
                      className={`px-2.5 pt-1.5 pb-1 text-[10.5px] font-medium text-[var(--faint)] tracking-[0.01em] ${
                        idx > 0 ? 'mt-1 border-t border-[var(--line)]' : ''
                      }`}
                    >
                      {opt.group}
                    </div>
                  )}
                  <div
                    ref={(el) => {
                      optionRefs.current[idx] = el
                    }}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled || undefined}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx)
                    }}
                    onMouseDown={(e) => {
                      // Prevent trigger blur before selection
                      e.preventDefault()
                    }}
                    onClick={() => commitOption(idx)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-[5px] rounded-[6px] text-[12.5px] transition-colors ${
                      opt.disabled
                        ? 'opacity-40 cursor-not-allowed text-[var(--faint)]'
                        : isActive
                          ? 'bg-[var(--sel)] text-[var(--text)] cursor-pointer'
                          : isSelected
                            ? 'bg-[var(--accent-soft)] text-[var(--text)] cursor-pointer'
                            : 'text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer'
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-1.5">
                      {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{opt.label}</div>
                        {opt.description && (
                          <div
                            className={`text-[10.5px] text-[var(--faint)] truncate ${
                              opt.descriptionMono ? 'font-mono' : ''
                            }`}
                          >
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-[13px] h-[13px] text-[var(--accent-text)] shrink-0" />
                    )}
                  </div>
                </React.Fragment>
              )
            })}
          </div>,
          document.body
        )}
    </>
  )
}
