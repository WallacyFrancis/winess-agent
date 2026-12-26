import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Asterisk,
  Check,
  Copy,
  KeyRound,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Ticket,
  Trash2,
  User
} from 'lucide-react'
import type { VaultSecretMeta, VaultSecretType } from '../../types'
import {
  formatVaultLastUsed,
  formatVaultUsedBySummary,
  VAULT_TYPE_LABELS
} from './vaultUtils'

interface VaultRowProps {
  secret: VaultSecretMeta
  onCopyRef: (secret: VaultSecretMeta) => void
  onEditMeta: (secret: VaultSecretMeta) => void
  onReplaceValue: (secret: VaultSecretMeta) => void
  onRequestDelete: (secret: VaultSecretMeta) => void
}

function renderTypeIcon(type: VaultSecretType): React.ReactNode {
  const cls = 'w-[14px] h-[14px]'
  switch (type) {
    case 'api-key':
      return <KeyRound strokeWidth={1.7} className={cls} />
    case 'token':
      return <Ticket strokeWidth={1.7} className={cls} />
    case 'password':
      return <Asterisk strokeWidth={1.7} className={cls} />
    case 'login':
      return <User strokeWidth={1.7} className={cls} />
  }
}

export const VaultRow: React.FC<VaultRowProps> = ({
  secret,
  onCopyRef,
  onEditMeta,
  onReplaceValue,
  onRequestDelete
}) => {
  const [menuOpen, setMenuOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [activeItemIndex, setActiveItemIndex] = useState(0)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false
  })

  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refText = `{{cofre:${secret.slug}}}`
  const usedBySummary = formatVaultUsedBySummary(secret.usedBy)
  const lastUsedText = formatVaultLastUsed(secret.lastUsedAt)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const triggerCopy = useCallback((): void => {
    onCopyRef(secret)
    setCopied(true)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopied(false), 1600)
  }, [onCopyRef, secret])

  const closeMenu = useCallback((returnFocus = false): void => {
    setMenuOpen(false)
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }, [])

  useLayoutEffect(() => {
    if (!menuOpen || !triggerRef.current) return

    const updatePosition = (): void => {
      const triggerEl = triggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const menuEl = menuRef.current
      const width = menuEl ? Math.max(menuEl.offsetWidth, 176) : 176
      const height = menuEl ? menuEl.offsetHeight : 148

      const spaceBelow = window.innerHeight - rect.bottom - 8
      const spaceAbove = rect.top - 8
      const openUpward = spaceBelow < height && spaceAbove > spaceBelow

      let top = openUpward ? rect.top - height - 4 : rect.bottom + 4
      top = Math.max(8, Math.min(top, window.innerHeight - height - 8))

      let left = rect.right - width
      if (left + width > window.innerWidth - 8) {
        left = window.innerWidth - width - 8
      }
      left = Math.max(8, left)

      setMenuPos({ top, left, ready: true })
    }

    updatePosition()
    const rafId = requestAnimationFrame(updatePosition)
    return () => cancelAnimationFrame(rafId)
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    setActiveItemIndex(0)
    const rafId = requestAnimationFrame(() => {
      itemRefs.current[0]?.focus()
    })

    const handlePointerDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        closeMenu(false)
      }
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeMenu(true)
        return
      }
      if (e.key === 'Tab') {
        closeMenu(false)
        return
      }
      const total = 4
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        const next = (activeItemIndex + 1) % total
        setActiveItemIndex(next)
        itemRefs.current[next]?.focus()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        const next = (activeItemIndex - 1 + total) % total
        setActiveItemIndex(next)
        itemRefs.current[next]?.focus()
      }
    }

    const handleScrollOrResize = (): void => {
      closeMenu(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScrollOrResize, true)
    window.addEventListener('resize', handleScrollOrResize)
    return () => {
      cancelAnimationFrame(rafId)
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScrollOrResize, true)
      window.removeEventListener('resize', handleScrollOrResize)
    }
  }, [menuOpen, activeItemIndex, closeMenu])

  return (
    <div
      className={`grid grid-cols-[28px_minmax(0,1fr)_96px_150px_76px_24px] gap-x-[14px] items-center min-h-[58px] px-[14px] py-[9px] border-t border-[var(--line)] first-of-type:border-t-0 transition-colors ${
        menuOpen ? 'bg-[var(--hover)]' : 'hover:bg-[var(--hover)]'
      }`}
    >
      <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
        {renderTypeIcon(secret.type)}
      </span>

      <div className="min-w-0">
        <div className="flex items-center gap-[6px] min-w-0">
          <span className="text-[13px] font-medium text-[var(--text)] tracking-[-0.01em] leading-[1.35] truncate">
            {secret.name}
          </span>
          {secret.type === 'login' && secret.username && (
            <span className="text-[11.5px] text-[var(--faint)] truncate shrink">
              · {secret.username}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={triggerCopy}
          title={`Copiar referência ${refText}`}
          className="mt-[2px] inline-flex items-center gap-[6px] font-mono text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] tracking-[-0.01em] leading-[1.35] transition-colors max-w-full"
        >
          <span className="truncate">{refText}</span>
          {copied ? (
            <Check
              strokeWidth={1.8}
              className="w-[11px] h-[11px] text-[var(--green)] shrink-0"
            />
          ) : (
            <Copy
              strokeWidth={1.6}
              className="w-[11px] h-[11px] text-[var(--faint)] shrink-0"
            />
          )}
        </button>
      </div>

      <span className="justify-self-start inline-flex items-center h-[20px] px-[7px] rounded-[5px] bg-[var(--field)] border border-[var(--fieldline)] text-[11px] text-[var(--muted)] whitespace-nowrap">
        {VAULT_TYPE_LABELS[secret.type]}
      </span>

      <span className="flex items-center gap-[6px] text-[12px] text-[var(--faint)] whitespace-nowrap min-w-0">
        <span className={`truncate ${usedBySummary.empty ? 'italic' : ''}`}>
          {usedBySummary.text}
        </span>
        {usedBySummary.pluginBadge && (
          <span className="inline-flex items-center h-[17px] px-[5px] rounded-[4px] border border-[var(--line)] text-[10.5px] text-[var(--faint)] leading-none shrink-0">
            Plugin
          </span>
        )}
      </span>

      <span className="text-[12px] text-[var(--faint)] whitespace-nowrap">{lastUsedText}</span>

      <button
        ref={triggerRef}
        type="button"
        aria-label={`Ações para ${secret.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          if (menuOpen) {
            closeMenu(false)
          } else {
            setMenuPos((prev) => ({ ...prev, ready: false }))
            setMenuOpen(true)
          }
        }}
        className={`w-[24px] h-[24px] rounded-[6px] grid place-items-center transition-colors ${
          menuOpen
            ? 'bg-[var(--sel)] text-[var(--text)]'
            : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
        }`}
      >
        <MoreHorizontal strokeWidth={1.7} className="w-[14px] h-[14px]" />
      </button>

      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: '176px',
              visibility: menuPos.ready ? 'visible' : 'hidden'
            }}
            className="z-[90] p-[4px] rounded-[9px] bg-[var(--menu)] border border-[var(--menuline)] shadow-winess-menu"
          >
            <button
              ref={(el) => {
                itemRefs.current[0] = el
              }}
              role="menuitem"
              type="button"
              onClick={() => {
                closeMenu(true)
                triggerCopy()
              }}
              className="w-full flex items-center gap-[8px] h-[28px] px-[8px] rounded-[6px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] focus:bg-[var(--hover)] outline-none whitespace-nowrap"
            >
              <Copy strokeWidth={1.6} className="w-[13px] h-[13px] text-[var(--muted)] shrink-0" />
              <span>Copiar referência</span>
            </button>
            <button
              ref={(el) => {
                itemRefs.current[1] = el
              }}
              role="menuitem"
              type="button"
              onClick={() => {
                closeMenu(false)
                onEditMeta(secret)
              }}
              className="w-full flex items-center gap-[8px] h-[28px] px-[8px] rounded-[6px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] focus:bg-[var(--hover)] outline-none whitespace-nowrap"
            >
              <Pencil
                strokeWidth={1.6}
                className="w-[13px] h-[13px] text-[var(--muted)] shrink-0"
              />
              <span>Editar</span>
            </button>
            <button
              ref={(el) => {
                itemRefs.current[2] = el
              }}
              role="menuitem"
              type="button"
              onClick={() => {
                closeMenu(false)
                onReplaceValue(secret)
              }}
              className="w-full flex items-center gap-[8px] h-[28px] px-[8px] rounded-[6px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] focus:bg-[var(--hover)] outline-none whitespace-nowrap"
            >
              <RefreshCw
                strokeWidth={1.6}
                className="w-[13px] h-[13px] text-[var(--muted)] shrink-0"
              />
              <span>Substituir valor</span>
            </button>
            <div className="h-[1px] bg-[var(--line)] my-[4px] mx-[2px]" />
            <button
              ref={(el) => {
                itemRefs.current[3] = el
              }}
              role="menuitem"
              type="button"
              onClick={() => {
                closeMenu(false)
                onRequestDelete(secret)
              }}
              className="w-full flex items-center gap-[8px] h-[28px] px-[8px] rounded-[6px] text-[12.5px] text-[var(--red-text)] hover:bg-[var(--red-soft)] focus:bg-[var(--red-soft)] outline-none whitespace-nowrap"
            >
              <Trash2
                strokeWidth={1.6}
                className="w-[13px] h-[13px] text-[var(--red-text)] shrink-0"
              />
              <span>Excluir</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  )
}
