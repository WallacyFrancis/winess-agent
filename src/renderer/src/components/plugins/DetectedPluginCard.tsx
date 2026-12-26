import React, { useState } from 'react'
import { AlertTriangle, Check, Download, Loader2, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { DetectedCliMcpEntry, PluginVaultStatus } from '../../types'
import { formatCliSourceBadge, getPluginEndpointPreview } from './pluginUtils'

export interface DetectedPluginCardProps {
  entry: DetectedCliMcpEntry
  vaultStatus: PluginVaultStatus | null
  onImport: (
    entry: DetectedCliMcpEntry,
    options: { removeFromCli: boolean; allowBasicText: boolean }
  ) => Promise<boolean>
}

export const DetectedPluginCard: React.FC<DetectedPluginCardProps> = ({
  entry,
  vaultStatus,
  onImport
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [removeFromCli, setRemoveFromCli] = useState(true)
  const [allowBasicText, setAllowBasicText] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const endpointPreview = getPluginEndpointPreview(entry)
  const sourceBadge = formatCliSourceBadge(entry.source, entry.projectName)
  const needsBasicTextWarning = Boolean(vaultStatus?.isBasicText && entry.hasPlaintextSecrets)

  const handleOpenConfirm = (): void => {
    setRemoveFromCli(true)
    setAllowBasicText(false)
    setErrorMsg(null)
    setConfirmOpen(true)
  }

  const handleConfirmImport = async (): Promise<void> => {
    if (needsBasicTextWarning && !allowBasicText) {
      setErrorMsg('Confirme o armazenamento sem chaveiro do sistema para continuar.')
      return
    }
    setIsImporting(true)
    setErrorMsg(null)
    try {
      const ok = await onImport(entry, { removeFromCli, allowBasicText })
      if (ok) {
        setConfirmOpen(false)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao importar plugin.')
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <div className="bg-[var(--raise)] border border-[var(--line)] rounded-[12px] p-[14px] flex flex-col gap-[10px] min-w-0">
      <div className="flex items-start justify-between gap-[10px] min-w-0">
        <div className="flex flex-col gap-[4px] min-w-0 flex-1">
          <div className="flex items-center gap-[6px] flex-wrap min-w-0">
            <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text)] truncate">
              {entry.name}
            </span>

            <span className="inline-flex items-center text-[10.5px] px-[7px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)] whitespace-nowrap shrink-0">
              {sourceBadge}
            </span>

            {entry.hasPlaintextSecrets && (
              <span
                title={`Chaves detectadas em texto aberto: ${entry.secretKeys.join(', ')}`}
                className="inline-flex items-center gap-[4px] text-[10.5px] px-[7px] py-[1px] rounded-full bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber-line)] whitespace-nowrap shrink-0"
              >
                <ShieldAlert className="w-[10.5px] h-[10.5px]" />
                <span>token em texto aberto</span>
              </span>
            )}

            {entry.alreadyImported && (
              <span className="inline-flex items-center gap-[3px] text-[10.5px] px-[7px] py-[1px] rounded-full bg-[var(--green-soft)] text-[var(--green-text)] border border-[var(--green-line)] whitespace-nowrap shrink-0">
                <Check className="w-[10px] h-[10px]" />
                <span>Já importado</span>
              </span>
            )}
          </div>

          <div
            title={endpointPreview}
            className="text-[11.5px] font-mono text-[var(--faint)] truncate"
          >
            {endpointPreview}
          </div>

          <div
            title={entry.configPath}
            className="text-[11px] text-[var(--faint)] truncate"
          >
            {entry.configPath}
          </div>
        </div>

        {!confirmOpen && (
          <button
            type="button"
            onClick={handleOpenConfirm}
            className={`inline-flex items-center gap-[5px] h-[28px] px-[10px] rounded-[7px] text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              entry.hasPlaintextSecrets
                ? 'bg-[var(--amber-soft)] hover:bg-[var(--amber-soft-hover)] text-[var(--amber)] border border-[var(--amber-line)]'
                : 'bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)]'
            }`}
          >
            {entry.hasPlaintextSecrets ? (
              <>
                <ShieldCheck className="w-[12.5px] h-[12.5px]" />
                <span>Importar e proteger</span>
              </>
            ) : (
              <>
                <Download className="w-[12.5px] h-[12.5px]" />
                <span>Importar</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Inline confirmation panel */}
      {confirmOpen && (
        <div className="pt-[10px] border-t border-[var(--line)] flex flex-col gap-[10px]">
          <label className="flex items-start gap-[8px] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={removeFromCli}
              onChange={(e) => setRemoveFromCli(e.target.checked)}
              disabled={isImporting}
              className="mt-[2px] accent-[var(--accent)] cursor-pointer"
            />
            <span className="text-[12px] text-[var(--text)] leading-[1.45]">
              <span className="font-medium">Remover do arquivo do CLI</span>
              <span className="block text-[11.5px] text-[var(--muted)] mt-[1px]">
                Um backup <span className="font-mono">.bak</span> é criado antes e apenas a
                entrada <span className="font-mono">"{entry.name}"</span> é removida.
              </span>
            </span>
          </label>

          {needsBasicTextWarning && (
            <div className="p-[9px] rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex flex-col gap-[6px]">
              <div className="flex items-start gap-[7px] text-[11.5px] text-[var(--amber)] leading-[1.4]">
                <AlertTriangle className="w-[13px] h-[13px] shrink-0 mt-[1px]" />
                <span>
                  O cofre do sistema está usando <span className="font-mono">basic_text</span>{' '}
                  neste ambiente Linux. Os segredos serão protegidos fora do JSON, mas sem
                  chaveiro nativo do SO.
                </span>
              </div>
              <label className="flex items-center gap-[7px] cursor-pointer text-[11.5px] text-[var(--text)] pl-[20px]">
                <input
                  type="checkbox"
                  checked={allowBasicText}
                  onChange={(e) => setAllowBasicText(e.target.checked)}
                  disabled={isImporting}
                  className="accent-[var(--accent)] cursor-pointer"
                />
                <span>Entendi, salvar segredos mesmo assim</span>
              </label>
            </div>
          )}

          {errorMsg && (
            <div className="text-[11.5px] text-[var(--red-text)]">{errorMsg}</div>
          )}

          <div className="flex items-center justify-end gap-[8px]">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => setConfirmOpen(false)}
              className="inline-flex items-center gap-[4px] h-[27px] px-[10px] rounded-[7px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-[12px] h-[12px]" />
              <span>Cancelar</span>
            </button>
            <button
              type="button"
              disabled={isImporting || (needsBasicTextWarning && !allowBasicText)}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-[5px] h-[27px] px-[11px] rounded-[7px] text-[12px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
            >
              {isImporting && <Loader2 className="w-[12px] h-[12px] animate-spin" />}
              <span>
                {entry.hasPlaintextSecrets ? 'Importar e proteger' : 'Confirmar importação'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
