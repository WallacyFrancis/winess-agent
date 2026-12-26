import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, Lock, MoreHorizontal, X } from 'lucide-react'
import { ActiveAgentId } from '../../../../shared/agents'
import type { VaultSecretMeta } from '../../types'
import {
  formatProviderDetail,
  getProviderPillState,
  ProviderPillState,
  ProviderRowData
} from './modelsSettingsUtils'
import { Toggle } from './Toggle'

export interface ProviderStatusPillProps {
  pill: ProviderPillState
}

export const ProviderStatusPill: React.FC<ProviderStatusPillProps> = ({ pill }) => {
  const pillStyle =
    pill.kind === 'testing'
      ? 'bg-[var(--field)] border-[var(--fieldline)] text-[var(--muted)]'
      : pill.kind === 'connected'
        ? 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]'
        : pill.kind === 'exhausted'
          ? 'bg-[var(--amber-soft)] border-[var(--amber-line)] text-[var(--amber-text)]'
          : 'bg-[var(--field)] border-[var(--fieldline)] text-[var(--muted)]'

  return (
    <span
      className={`h-[22px] px-[8px] rounded-full text-[11px] font-medium inline-flex items-center gap-[5px] border shrink-0 ${pillStyle}`}
    >
      {pill.kind === 'testing' ? (
        <Loader2 className="w-[11px] h-[11px] animate-spin text-[var(--accent-text)] shrink-0" />
      ) : (
        <span
          className={`w-[6px] h-[6px] rounded-full shrink-0 ${
            pill.kind === 'connected'
              ? 'bg-[var(--green)]'
              : pill.kind === 'exhausted'
                ? 'bg-[var(--amber)]'
                : 'bg-[var(--faint)]'
          }`}
        />
      )}
      <span>{pill.label}</span>
    </span>
  )
}

export interface ProviderRowProps {
  provider: ProviderRowData
  isTesting: boolean
  isRefreshingModels: boolean
  secretRef?: string
  vaultSecrets?: VaultSecretMeta[]
  onToggleEnabled: (agentId: ActiveAgentId, enabled: boolean) => void
  onTest: (agentId: ActiveAgentId) => void | Promise<void>
  onRefreshModels: (agentId: ActiveAgentId) => void | Promise<void>
  onChangeSecretRef?: (agentId: ActiveAgentId, secretRef: string) => void
}

export const ProviderRow: React.FC<ProviderRowProps> = ({
  provider,
  isTesting,
  isRefreshingModels,
  secretRef = '',
  vaultSecrets = [],
  onToggleEnabled,
  onTest,
  onRefreshModels,
  onChangeSecretRef
}) => {
  const [menuOpen, setMenuOpen] = useState(false)
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false)
  const [vaultPickerPos, setVaultPickerPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0
  })
  const vaultTriggerRef = useRef<HTMLButtonElement>(null)
  const vaultPickerRef = useRef<HTMLDivElement>(null)
  const [activeItemIndex, setActiveItemIndex] = useState(0)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false
  })

  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])

  const pill = getProviderPillState(provider.quotaStatus, provider.available, isTesting)
  const detailText = formatProviderDetail(provider)
  const isExhausted = !isTesting && provider.available && provider.quotaStatus === 'exhausted'

  const closeMenu = useCallback((returnFocus = false): void => {
    setMenuOpen(false)
    if (returnFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus()
      })
    }
  }, [])

  useLayoutEffect(() => {
    if (!menuOpen || !triggerRef.current) return

    const updatePosition = (): void => {
      const triggerEl = triggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const menuEl = menuRef.current
      const width = menuEl ? Math.max(menuEl.offsetWidth, 168) : 168
      const height = menuEl ? menuEl.offsetHeight : 76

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
    requestAnimationFrame(() => {
      itemRefs.current[activeItemIndex]?.focus()
    })
  }, [menuOpen, activeItemIndex])

  useEffect(() => {
    if (!menuOpen) return

    const handleMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      closeMenu(false)
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeMenu(true)
      }
    }

    const handleResize = (): void => closeMenu(false)
    const handleScroll = (): void => closeMenu(false)

    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('resize', handleResize)
    window.addEventListener('scroll', handleScroll, true)

    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [menuOpen, closeMenu])

  useEffect(() => {
    if (!vaultPickerOpen) return
    const updatePos = (): void => {
      const el = vaultTriggerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const width = 240
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
      const top = Math.min(rect.bottom + 4, window.innerHeight - 240)
      setVaultPickerPos({ top, left })
    }
    updatePos()
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        vaultPickerRef.current &&
        !vaultPickerRef.current.contains(target) &&
        vaultTriggerRef.current &&
        !vaultTriggerRef.current.contains(target)
      ) {
        setVaultPickerOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setVaultPickerOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', updatePos)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', updatePos)
    }
  }, [vaultPickerOpen])

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const canRefresh = provider.available && !isRefreshingModels
    const enabledIndexes = canRefresh ? [0, 1] : [0]

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault()
        const curr = enabledIndexes.indexOf(activeItemIndex)
        const next = enabledIndexes[(curr + 1) % enabledIndexes.length]
        setActiveItemIndex(next)
        break
      }
      case 'ArrowUp': {
        e.preventDefault()
        const curr = enabledIndexes.indexOf(activeItemIndex)
        const next =
          enabledIndexes[(curr - 1 + enabledIndexes.length) % enabledIndexes.length]
        setActiveItemIndex(next)
        break
      }
      case 'Home':
        e.preventDefault()
        setActiveItemIndex(enabledIndexes[0])
        break
      case 'End':
        e.preventDefault()
        setActiveItemIndex(enabledIndexes[enabledIndexes.length - 1])
        break
      case 'Tab':
        closeMenu(false)
        break
    }
  }

  return (
    <div
      className={`py-[12px] px-[14px] flex items-center justify-between gap-3 transition-colors ${
        isExhausted
          ? 'shadow-[inset_2px_0_0_var(--amber)] bg-[color-mix(in_srgb,var(--amber-soft)_45%,transparent)]'
          : ''
      }`}
    >
      <div className="flex items-center gap-[10px] min-w-0 flex-1">
        <div className="w-[24px] h-[24px] rounded-[6px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center font-mono text-[10px] font-semibold text-[var(--muted)] shrink-0 select-none">
          {provider.monogram}
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-[var(--text)] leading-snug truncate">
            {provider.name}
          </div>
          <div
            className="font-mono text-[11.5px] text-[var(--muted)] mt-[1px] truncate"
            title={provider.resolvedPath || undefined}
          >
            {detailText}
          </div>
          {secretRef && (
            <div className="mt-[3px] inline-flex items-center gap-[5px] font-mono text-[11px] text-[var(--muted)] max-w-full">
              <Lock strokeWidth={1.6} className="w-[11px] h-[11px] text-[var(--faint)] shrink-0" />
              <span className="truncate">{secretRef}</span>
              {onChangeSecretRef && (
                <button
                  type="button"
                  title="Remover vínculo do Cofre"
                  aria-label={`Remover vínculo do Cofre de ${provider.name}`}
                  onClick={() => onChangeSecretRef(provider.id, '')}
                  className="text-[var(--faint)] hover:text-[var(--red-text)] transition-colors ml-[2px]"
                >
                  <X strokeWidth={1.8} className="w-[11px] h-[11px]" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-[10px] shrink-0">
        {!secretRef && onChangeSecretRef && (
          <button
            ref={vaultTriggerRef}
            type="button"
            onClick={() => setVaultPickerOpen((prev) => !prev)}
            className="text-[12px] font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap cursor-pointer"
          >
            Escolher do Cofre
          </button>
        )}
        <ProviderStatusPill pill={pill} />

        <Toggle
          checked={provider.available && provider.enabled}
          disabled={!provider.available}
          title={!provider.available ? 'CLI não encontrado no sistema' : undefined}
          ariaLabel={`Ativar ${provider.name}`}
          onChange={(checked) => onToggleEnabled(provider.id, checked)}
        />

        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`Ações para ${provider.name}`}
          onClick={() => {
            if (menuOpen) {
              closeMenu(false)
            } else {
              setActiveItemIndex(0)
              setMenuOpen(true)
            }
          }}
          className="w-[28px] h-[28px] rounded-[6px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
        >
          {isRefreshingModels ? (
            <Loader2 className="w-[14px] h-[14px] animate-spin text-[var(--accent-text)]" />
          ) : (
            <MoreHorizontal className="w-[15px] h-[15px]" />
          )}
        </button>
      </div>

      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Ações para ${provider.name}`}
            onKeyDown={handleMenuKeyDown}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              minWidth: 168,
              visibility: menuPos.ready ? 'visible' : 'hidden'
            }}
            className="fixed z-[120] bg-[var(--menu)] border border-[var(--menuline)] shadow-winess-menu rounded-[10px] p-[5px] flex flex-col gap-[2px] select-none"
          >
            <button
              ref={(el) => {
                itemRefs.current[0] = el
              }}
              type="button"
              role="menuitem"
              disabled={isTesting}
              onClick={() => {
                closeMenu(false)
                void onTest(provider.id)
              }}
              className="w-full text-left px-2.5 py-[6px] rounded-[6px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] focus-visible:outline-none focus-visible:bg-[var(--sel)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              Testar
            </button>

            <button
              ref={(el) => {
                itemRefs.current[1] = el
              }}
              type="button"
              role="menuitem"
              disabled={!provider.available || isRefreshingModels}
              onClick={() => {
                closeMenu(false)
                void onRefreshModels(provider.id)
              }}
              className="w-full text-left px-2.5 py-[6px] rounded-[6px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] focus-visible:outline-none focus-visible:bg-[var(--sel)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              Atualizar modelos
            </button>
          </div>,
          document.body
        )}

      {vaultPickerOpen &&
        onChangeSecretRef &&
        createPortal(
          <div
            ref={vaultPickerRef}
            style={{ top: vaultPickerPos.top, left: vaultPickerPos.left, width: 240 }}
            className="fixed z-[120] bg-[var(--menu)] border border-[var(--menuline)] shadow-winess-menu rounded-[10px] p-[6px] flex flex-col gap-[2px] max-h-[220px] overflow-y-auto"
          >
            <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--faint)] uppercase tracking-[0.04em]">
              Segredos do Cofre
            </div>
            {vaultSecrets.length === 0 ? (
              <div className="px-2 py-2 text-[12px] text-[var(--muted)]">
                Nenhum segredo no Cofre. Crie em Configurações &gt; Cofre.
              </div>
            ) : (
              vaultSecrets.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    onChangeSecretRef(provider.id, `{{cofre:${sec.slug}}}`)
                    setVaultPickerOpen(false)
                  }}
                  className="w-full text-left px-2 py-[6px] rounded-[6px] hover:bg-[var(--hover)] transition-colors flex flex-col gap-[1px]"
                >
                  <span className="text-[12.5px] font-medium text-[var(--text)] truncate">
                    {sec.name}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--muted)] truncate">
                    {`{{cofre:${sec.slug}}}`}
                  </span>
                </button>
              ))
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
