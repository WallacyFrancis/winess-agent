import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Cog, Eye } from 'lucide-react'
import { KanbanColumn, KanbanColumnColor, KanbanColumnRole } from '../../types'
import {
  COLUMN_COLOR_OPTIONS,
  getColumnColorMeta,
  getColumnRoleLabel
} from './kanbanUtils'

interface ColumnMenuProps {
  column: KanbanColumn
  colIndex: number
  totalColumns: number
  anchorRect: DOMRect | null
  onRename: () => void
  onChangeEmoji: () => void
  onChangeColor: (color: KanbanColumnColor) => void
  onChangeRole: (role?: KanbanColumnRole) => void
  onMoveLeft: () => void
  onMoveRight: () => void
  onDelete: () => void
  onClose: () => void
}

type SubmenuType = 'none' | 'color' | 'role'

const ROLE_OPTIONS: Array<{ id: KanbanColumnRole | undefined; label: string }> = [
  { id: undefined, label: 'Nenhum' },
  { id: 'running', label: 'Em execução' },
  { id: 'review', label: 'Revisão' }
]

export const ColumnMenu: React.FC<ColumnMenuProps> = ({
  column,
  colIndex,
  totalColumns,
  anchorRect,
  onRename,
  onChangeEmoji,
  onChangeColor,
  onChangeRole,
  onMoveLeft,
  onMoveRight,
  onDelete,
  onClose
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const colorRowRef = useRef<HTMLButtonElement>(null)
  const roleRowRef = useRef<HTMLButtonElement>(null)

  const [activeIndex, setActiveIndex] = useState<number>(0)
  const [submenu, setSubmenu] = useState<SubmenuType>('none')
  const [subActiveIndex, setSubActiveIndex] = useState<number>(0)
  const [pos, setPos] = useState<{ top: number; left: number; subLeft: number; subTop: number }>({
    top: anchorRect ? anchorRect.bottom + 6 : 120,
    left: anchorRect ? Math.max(12, anchorRect.right - 212) : 200,
    subLeft: anchorRect ? Math.max(12, anchorRect.right - 212) + 216 : 416,
    subTop: anchorRect ? anchorRect.bottom + 65 : 185
  })

  const canMoveLeft = colIndex > 0
  const canMoveRight = colIndex < totalColumns - 1
  const canDelete = totalColumns > 1
  const currentColorMeta = getColumnColorMeta(column.color)

  useLayoutEffect(() => {
    if (!anchorRect) return
    const menuWidth = 212
    const subWidth = 176
    let left = anchorRect.right - menuWidth
    if (left < 12) left = 12
    if (left + menuWidth > window.innerWidth - 12) {
      left = window.innerWidth - menuWidth - 12
    }
    let top = anchorRect.bottom + 6
    if (top + 280 > window.innerHeight - 12) {
      top = Math.max(12, anchorRect.top - 280)
    }

    let subLeft = left + menuWidth + 4
    if (subLeft + subWidth > window.innerWidth - 12) {
      subLeft = Math.max(12, left - subWidth - 4)
    }

    let subTop = top + 90
    if (submenu === 'color' && colorRowRef.current) {
      subTop = colorRowRef.current.getBoundingClientRect().top - 5
    } else if (submenu === 'role' && roleRowRef.current) {
      subTop = roleRowRef.current.getBoundingClientRect().top - 5
    }
    if (subTop + 340 > window.innerHeight - 12) {
      subTop = Math.max(12, window.innerHeight - 350)
    }

    setPos({ top, left, subLeft, subTop })
  }, [anchorRect, submenu])

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [onClose])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (submenu !== 'none') {
          setSubmenu('none')
        } else {
          onClose()
        }
        return
      }

      if (submenu !== 'none') {
        const listLen = submenu === 'color' ? COLUMN_COLOR_OPTIONS.length : ROLE_OPTIONS.length
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          setSubActiveIndex((prev) => (prev + 1) % listLen)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          setSubActiveIndex((prev) => (prev - 1 + listLen) % listLen)
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          setSubmenu('none')
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (submenu === 'color') {
            const picked = COLUMN_COLOR_OPTIONS[subActiveIndex]
            if (picked) {
              onChangeColor(picked.id)
              onClose()
            }
          } else if (submenu === 'role') {
            const picked = ROLE_OPTIONS[subActiveIndex]
            onChangeRole(picked?.id)
            onClose()
          }
        }
        return
      }

      const mainItemCount = 7
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((prev) => (prev + 1) % mainItemCount)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((prev) => (prev - 1 + mainItemCount) % mainItemCount)
      } else if (e.key === 'ArrowRight') {
        if (activeIndex === 2) {
          e.preventDefault()
          const idx = COLUMN_COLOR_OPTIONS.findIndex((c) => c.id === column.color)
          setSubActiveIndex(idx >= 0 ? idx : 0)
          setSubmenu('color')
        } else if (activeIndex === 3) {
          e.preventDefault()
          const idx = ROLE_OPTIONS.findIndex((r) => r.id === column.role)
          setSubActiveIndex(idx >= 0 ? idx : 0)
          setSubmenu('role')
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        if (activeIndex === 0) {
          onRename()
          onClose()
        } else if (activeIndex === 1) {
          onChangeEmoji()
        } else if (activeIndex === 2) {
          const idx = COLUMN_COLOR_OPTIONS.findIndex((c) => c.id === column.color)
          setSubActiveIndex(idx >= 0 ? idx : 0)
          setSubmenu('color')
        } else if (activeIndex === 3) {
          const idx = ROLE_OPTIONS.findIndex((r) => r.id === column.role)
          setSubActiveIndex(idx >= 0 ? idx : 0)
          setSubmenu('role')
        } else if (activeIndex === 4 && canMoveLeft) {
          onMoveLeft()
          onClose()
        } else if (activeIndex === 5 && canMoveRight) {
          onMoveRight()
          onClose()
        } else if (activeIndex === 6 && canDelete) {
          onDelete()
          onClose()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [
    activeIndex,
    submenu,
    subActiveIndex,
    column.color,
    column.role,
    canMoveLeft,
    canMoveRight,
    canDelete,
    onRename,
    onChangeEmoji,
    onChangeColor,
    onChangeRole,
    onMoveLeft,
    onMoveRight,
    onDelete,
    onClose
  ])

  return (
    <div ref={containerRef}>
      <div
        role="menu"
        aria-label={`Menu da coluna ${column.title}`}
        style={{ top: pos.top, left: pos.left }}
        className="fixed z-50 w-[212px] p-[5px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-winess-menu select-none"
      >
        {/* Header */}
        <div className="text-[11px] text-[var(--faint)] px-[9px] pt-[6px] pb-[4px] font-medium flex items-center gap-1.5 truncate">
          {column.emoji && <i className="emo">{column.emoji}</i>}
          <span className="truncate">{column.title}</span>
        </div>

        {/* 1. Renomear */}
        <button
          type="button"
          role="menuitem"
          onMouseEnter={() => {
            setActiveIndex(0)
            setSubmenu('none')
          }}
          onClick={() => {
            onRename()
            onClose()
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap cursor-pointer ${
            activeIndex === 0 ? 'bg-[var(--sel)]' : 'hover:bg-[var(--sel)]'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15.5 4.5l4 4L8 20H4v-4z" />
          </svg>
          <span>Renomear</span>
        </button>

        {/* 2. Alterar emoji */}
        <button
          type="button"
          role="menuitem"
          onMouseEnter={() => {
            setActiveIndex(1)
            setSubmenu('none')
          }}
          onClick={() => {
            onChangeEmoji()
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap cursor-pointer ${
            activeIndex === 1 ? 'bg-[var(--sel)]' : 'hover:bg-[var(--sel)]'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" />
            <path strokeWidth="2.4" d="M9 9.5h.01M15 9.5h.01" />
          </svg>
          <span>Alterar emoji</span>
        </button>

        {/* 3. Cor */}
        <button
          ref={colorRowRef}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={submenu === 'color'}
          onMouseEnter={() => {
            setActiveIndex(2)
            const idx = COLUMN_COLOR_OPTIONS.findIndex((c) => c.id === column.color)
            setSubActiveIndex(idx >= 0 ? idx : 0)
            setSubmenu('color')
          }}
          onClick={() => {
            const idx = COLUMN_COLOR_OPTIONS.findIndex((c) => c.id === column.color)
            setSubActiveIndex(idx >= 0 ? idx : 0)
            setSubmenu('color')
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap cursor-pointer ${
            activeIndex === 2 || submenu === 'color' ? 'bg-[var(--sel)]' : 'hover:bg-[var(--sel)]'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1.1-.9-1.4-.9-2.4 0-.9.7-1.5 1.6-1.5H17a4 4 0 0 0 4-4c0-4.7-4-8.5-9-8.5z" />
            <path strokeWidth="2.4" d="M7.5 11h.01M10 7.5h.01M14.5 7.5h.01" />
          </svg>
          <span>Cor</span>
          <span className="ml-auto text-[var(--faint)] text-[11.5px] flex items-center gap-[4px]">
            <span
              className="w-[16px] h-[16px] rounded-[4px] border border-[var(--fieldline)] shrink-0"
              style={{ background: currentColorMeta.swatch }}
            />
            <ChevronRight className="w-3 h-3 text-[var(--muted)]" />
          </span>
        </button>

        {/* 4. Papel */}
        <button
          ref={roleRowRef}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={submenu === 'role'}
          onMouseEnter={() => {
            setActiveIndex(3)
            const idx = ROLE_OPTIONS.findIndex((r) => r.id === column.role)
            setSubActiveIndex(idx >= 0 ? idx : 0)
            setSubmenu('role')
          }}
          onClick={() => {
            const idx = ROLE_OPTIONS.findIndex((r) => r.id === column.role)
            setSubActiveIndex(idx >= 0 ? idx : 0)
            setSubmenu('role')
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap cursor-pointer ${
            activeIndex === 3 || submenu === 'role' ? 'bg-[var(--sel)]' : 'hover:bg-[var(--sel)]'
          }`}
        >
          {column.role === 'review' ? (
            <Eye className="w-[14px] h-[14px] text-[var(--muted)] shrink-0" />
          ) : (
            <Cog className="w-[14px] h-[14px] text-[var(--muted)] shrink-0" />
          )}
          <span>Papel</span>
          <span className="ml-auto text-[var(--faint)] text-[11.5px] flex items-center gap-[4px]">
            <span>{getColumnRoleLabel(column.role)}</span>
            <ChevronRight className="w-3 h-3 text-[var(--muted)]" />
          </span>
        </button>

        <div className="h-[1px] bg-[var(--line)] my-[4px] mx-[2px]" />

        {/* 5. Mover para esquerda */}
        <button
          type="button"
          role="menuitem"
          disabled={!canMoveLeft}
          onMouseEnter={() => {
            setActiveIndex(4)
            setSubmenu('none')
          }}
          onClick={() => {
            if (!canMoveLeft) return
            onMoveLeft()
            onClose()
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap ${
            !canMoveLeft
              ? 'opacity-40 cursor-not-allowed'
              : activeIndex === 4
                ? 'bg-[var(--sel)] cursor-pointer'
                : 'hover:bg-[var(--sel)] cursor-pointer'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          <span>Mover para esquerda</span>
        </button>

        {/* 6. Mover para direita */}
        <button
          type="button"
          role="menuitem"
          disabled={!canMoveRight}
          onMouseEnter={() => {
            setActiveIndex(5)
            setSubmenu('none')
          }}
          onClick={() => {
            if (!canMoveRight) return
            onMoveRight()
            onClose()
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap ${
            !canMoveRight
              ? 'opacity-40 cursor-not-allowed'
              : activeIndex === 5
                ? 'bg-[var(--sel)] cursor-pointer'
                : 'hover:bg-[var(--sel)] cursor-pointer'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
          <span>Mover para direita</span>
        </button>

        <div className="h-[1px] bg-[var(--line)] my-[4px] mx-[2px]" />

        {/* 7. Excluir coluna */}
        <button
          type="button"
          role="menuitem"
          disabled={!canDelete}
          onMouseEnter={() => {
            setActiveIndex(6)
            setSubmenu('none')
          }}
          onClick={() => {
            if (!canDelete) return
            onDelete()
            onClose()
          }}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--red-text)] whitespace-nowrap ${
            !canDelete
              ? 'opacity-40 cursor-not-allowed'
              : activeIndex === 6
                ? 'bg-[var(--sel)] cursor-pointer'
                : 'hover:bg-[var(--sel)] cursor-pointer'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--red-text)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
          <span>Excluir coluna</span>
        </button>
      </div>

      {/* Color Submenu */}
      {submenu === 'color' && (
        <div
          role="menu"
          aria-label="Cor da coluna"
          style={{ top: pos.subTop, left: pos.subLeft }}
          className="fixed z-50 w-[176px] p-[5px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-winess-menu select-none"
        >
          <div className="text-[11px] text-[var(--faint)] px-[9px] pt-[6px] pb-[4px] font-medium">
            Cor da coluna
          </div>
          {COLUMN_COLOR_OPTIONS.map((c, idx) => {
            const isSelected = column.color === c.id
            const isHov = subActiveIndex === idx
            return (
              <button
                key={c.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onMouseEnter={() => setSubActiveIndex(idx)}
                onClick={() => {
                  onChangeColor(c.id)
                  onClose()
                }}
                className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap cursor-pointer ${
                  isHov || isSelected ? 'bg-[var(--sel)]' : 'hover:bg-[var(--sel)]'
                }`}
              >
                <span
                  className="w-[16px] h-[16px] rounded-[4px] border border-[var(--fieldline)] shrink-0"
                  style={{ background: c.swatch }}
                />
                <span>{c.label}</span>
                {isSelected && (
                  <span className="ml-auto text-[var(--faint)]">
                    <Check className="w-[13px] h-[13px]" />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* Role Submenu */}
      {submenu === 'role' && (
        <div
          role="menu"
          aria-label="Papel da coluna"
          style={{ top: pos.subTop, left: pos.subLeft }}
          className="fixed z-50 w-[176px] p-[5px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-winess-menu select-none"
        >
          <div className="text-[11px] text-[var(--faint)] px-[9px] pt-[6px] pb-[4px] font-medium">
            Papel da coluna
          </div>
          {ROLE_OPTIONS.map((opt, idx) => {
            const isSelected = column.role === opt.id
            const isHov = subActiveIndex === idx
            return (
              <button
                key={opt.id || 'none'}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onMouseEnter={() => setSubActiveIndex(idx)}
                onClick={() => {
                  onChangeRole(opt.id)
                  onClose()
                }}
                className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] whitespace-nowrap cursor-pointer ${
                  isHov || isSelected ? 'bg-[var(--sel)]' : 'hover:bg-[var(--sel)]'
                }`}
              >
                {opt.id === 'running' ? (
                  <Cog className="w-[14px] h-[14px] text-[var(--muted)] shrink-0" />
                ) : opt.id === 'review' ? (
                  <Eye className="w-[14px] h-[14px] text-[var(--muted)] shrink-0" />
                ) : (
                  <span className="w-[14px] h-[14px] shrink-0" />
                )}
                <span>{opt.label}</span>
                {isSelected && (
                  <span className="ml-auto text-[var(--faint)]">
                    <Check className="w-[13px] h-[13px]" />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
