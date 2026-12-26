import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, RefreshCw } from 'lucide-react'
import { AgentId, CliModelOption, CliModelsCacheMap } from '../../types'
import { getDynamicModelsForProvider } from '../../constants/models'

interface AgentModelPopoverProps {
  cliId: AgentId
  currentModelId: string
  modelsCache: CliModelsCacheMap
  anchorRect: DOMRect | null
  onSelectModel: (model: CliModelOption) => void
  onRefreshModels: (cliId: AgentId) => Promise<void> | void
  onClose: () => void
}

export const AgentModelPopover: React.FC<AgentModelPopoverProps> = ({
  cliId,
  currentModelId,
  modelsCache,
  anchorRect,
  onSelectModel,
  onRefreshModels,
  onClose
}) => {
  const popoverRef = useRef<HTMLDivElement>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [customId, setCustomId] = useState('')
  const [showCustomInput, setShowCustomInput] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number }>({
    top: anchorRect ? anchorRect.bottom + 6 : 120,
    left: anchorRect ? anchorRect.left : 200
  })

  const models = getDynamicModelsForProvider(modelsCache, cliId)
  const discoveredCount = Math.max(0, models.length - 1)

  useEffect(() => {
    if (
      currentModelId &&
      currentModelId !== 'default' &&
      !models.some((m) => m.id === currentModelId)
    ) {
      setCustomId(currentModelId)
      setShowCustomInput(true)
    }
  }, [currentModelId, models])

  useLayoutEffect(() => {
    if (!anchorRect) return
    const width = 300
    const height = 310
    let left = anchorRect.left
    let top = anchorRect.bottom + 6

    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12)
    }
    if (top + height > window.innerHeight - 12) {
      top = Math.max(12, anchorRect.top - height - 6)
    }
    setPosition({ top, left })
  }, [anchorRect])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const handleMouseDown = (e: MouseEvent): void => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('mousedown', handleMouseDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('mousedown', handleMouseDown)
    }
  }, [onClose])

  const handleRefresh = async (): Promise<void> => {
    if (isRefreshing) return
    setIsRefreshing(true)
    try {
      await onRefreshModels(cliId)
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Selecionar modelo do agente"
      style={{ top: position.top, left: position.left }}
      className="fixed z-50 w-[300px] p-1.5 bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-winess-menu select-none text-[var(--text)]"
    >
      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[var(--line)] mb-1">
        <span className="text-[11.5px] font-medium text-[var(--muted)]">
          Modelo ({cliId === 'antigravity' ? 'agy' : cliId})
        </span>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isRefreshing}
          aria-label="Atualizar modelos"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[11px] text-[var(--text)] border border-[var(--line)] transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw
            className={`w-3 h-3 ${isRefreshing ? 'animate-spin text-[var(--accent-text)]' : 'text-[var(--muted)]'}`}
          />
          <span>Atualizar</span>
        </button>
      </div>

      <div className="max-h-[230px] overflow-y-auto flex flex-col gap-0.5">
        {models.map((m) => {
          const isSelected = currentModelId === m.id && !showCustomInput
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onSelectModel(m)
                onClose()
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[var(--accent-soft)] text-[var(--text)]'
                  : 'text-[var(--text)] hover:bg-[var(--sel)]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate">{m.label}</div>
                {!m.isDefault && m.id !== m.label && (
                  <div className="text-[10.5px] font-mono text-[var(--faint)] truncate">
                    {m.id}
                  </div>
                )}
              </div>
              {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />}
            </button>
          )
        })}

        {(discoveredCount === 0 || showCustomInput) && (
          <div className="px-2 py-1.5 border-t border-[var(--line)] mt-1 flex flex-col gap-1.5">
            {!showCustomInput ? (
              <button
                type="button"
                onClick={() => setShowCustomInput(true)}
                className="w-full text-left text-[12px] text-[var(--accent-text)] hover:underline cursor-pointer"
              >
                Informar ID do modelo…
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customId}
                  onChange={(e) => setCustomId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customId.trim()) {
                      e.preventDefault()
                      onSelectModel({
                        id: customId.trim(),
                        label: customId.trim()
                      })
                      onClose()
                    }
                  }}
                  placeholder="ID do modelo…"
                  aria-label="Informar ID do modelo"
                  className="flex-1 h-[26px] px-2 rounded-[6px] bg-[var(--field)] border border-[var(--fieldline)] text-[11.5px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!customId.trim()}
                  onClick={() => {
                    if (!customId.trim()) return
                    onSelectModel({
                      id: customId.trim(),
                      label: customId.trim()
                    })
                    onClose()
                  }}
                  className="h-[26px] px-2 rounded-[6px] bg-[var(--accent)] text-white text-[11.5px] font-medium disabled:opacity-40 cursor-pointer"
                >
                  OK
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
