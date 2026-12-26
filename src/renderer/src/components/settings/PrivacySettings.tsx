import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import {
  formatBytes,
  getPrivacyCategory,
  PRIVACY_CATEGORIES,
  PrivacyCategoryId,
  PrivacyClearResult,
  PrivacyStorageUsage
} from '../../../../shared/privacy'
import { PrivacyClearModal } from './PrivacyClearModal'
import {
  cleanPrivacyError,
  formatItemCount,
  PRIVACY_CATEGORY_LABELS,
  PRIVACY_CLEAR_CONSEQUENCES,
  showPrivacyToast,
  sortUsageRows
} from './privacyUtils'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { formatHomePath, SETTINGS_SECTION_LABELS } from './settingsUtils'
import { Toggle } from './Toggle'

export interface PrivacySettingsProps {
  description: string
  homeDir: string
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onDataCleared: (categories: PrivacyCategoryId[]) => void | Promise<void>
}

const CARD = 'bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden'
const BUTTON =
  'inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const ERROR_BOX =
  'mx-[14px] mb-[12px] px-[10px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]'
const BLOCKED_HINT = 'Aguarde os agentes em execução terminarem antes de limpar estes dados.'

const CLEARABLE = PRIVACY_CATEGORIES.filter((category) => category.clearable)

const UsageLine: React.FC<{
  label: string
  count: string
  bytes: number
  totalBytes: number
}> = ({ label, count, bytes, totalBytes }) => (
  <div className="px-[14px] py-[8px]">
    <div className="flex items-baseline gap-[8px]">
      <span className="text-[12.5px] text-[var(--text)]">{label}</span>
      <span className="text-[11.5px] text-[var(--muted)]">{count}</span>
      <span className="ml-auto font-mono text-[12px] text-[var(--text)]">{formatBytes(bytes)}</span>
    </div>
    <div className="mt-[5px] h-[4px] rounded-full bg-[var(--field)] overflow-hidden">
      <div
        className="h-[4px] rounded-full bg-[var(--accent)]"
        style={{ width: `${totalBytes > 0 ? Math.min(100, (bytes / totalBytes) * 100) : 0}%` }}
      />
    </div>
  </div>
)

export const PrivacySettings: React.FC<PrivacySettingsProps> = ({
  description,
  homeDir,
  saveState,
  lastSavedAt,
  onDataCleared
}) => {
  const [usage, setUsage] = useState<PrivacyStorageUsage | null>(null)
  const [measuring, setMeasuring] = useState(true)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [includeSessions, setIncludeSessions] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [clearTarget, setClearTarget] = useState<PrivacyCategoryId | null>(null)

  const measure = useCallback(async (): Promise<void> => {
    setMeasuring(true)
    setStorageError(null)
    try {
      setUsage(await window.winessAPI.privacy.getUsage())
    } catch (err) {
      setStorageError(cleanPrivacyError(err, 'Não foi possível medir o armazenamento.'))
    } finally {
      setMeasuring(false)
    }
  }, [])

  useEffect(() => {
    void measure()
  }, [measure])

  const handleOpenDir = async (): Promise<void> => {
    setStorageError(null)
    try {
      const result = await window.winessAPI.privacy.openDir()
      if (!result.ok) setStorageError(result.error || 'Não foi possível abrir a pasta.')
    } catch (err) {
      setStorageError(cleanPrivacyError(err, 'Não foi possível abrir a pasta.'))
    }
  }

  const handleExport = async (): Promise<void> => {
    setExporting(true)
    setExported(false)
    setExportError(null)
    try {
      const result = await window.winessAPI.privacy.exportDiagnostic({ includeSessions })
      if (result.ok) {
        setExported(true)
        showPrivacyToast(`Diagnóstico exportado (${formatBytes(result.bytes)})`)
      } else if (!result.canceled) {
        setExportError(result.error || 'Não foi possível exportar o diagnóstico.')
      }
    } catch (err) {
      setExportError(cleanPrivacyError(err, 'Não foi possível exportar o diagnóstico.'))
    } finally {
      setExporting(false)
    }
  }

  const handleShowExport = async (): Promise<void> => {
    setExportError(null)
    try {
      const result = await window.winessAPI.privacy.showLastExport()
      if (!result.ok) setExportError(result.error || 'Não foi possível mostrar o arquivo.')
    } catch (err) {
      setExportError(cleanPrivacyError(err, 'Não foi possível mostrar o arquivo.'))
    }
  }

  const handleCleared = (result: PrivacyClearResult): void => {
    setUsage(result.usage)
    setClearTarget(null)
    showPrivacyToast('Dados limpos')
    void onDataCleared(result.cleared)
  }

  const rowOf = (id: PrivacyCategoryId): { bytes: number } | undefined =>
    usage?.rows.find((row) => row.id === id)
  const runningAgents = usage?.runningAgents ?? 0

  return (
    <>
      <SettingsHeader
        title={SETTINGS_SECTION_LABELS.privacy}
        description={description}
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      <section className={CARD}>
        <div className="flex items-center gap-[12px] px-[14px] py-[12px] border-b border-[var(--line)]">
          <div className="min-w-0">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">Armazenamento local</h2>
            <div className="font-mono text-[11.5px] text-[var(--muted)] truncate">
              {usage ? formatHomePath(usage.rootPath, homeDir) : '~/.winess'}
            </div>
          </div>
          <span className="ml-auto font-mono text-[17px] font-semibold text-[var(--text)] whitespace-nowrap">
            {usage ? formatBytes(usage.totalBytes) : '…'}
          </span>
          <button type="button" className={BUTTON} onClick={handleOpenDir}>
            Abrir pasta
          </button>
          <button type="button" className={BUTTON} disabled={measuring} onClick={measure}>
            <RefreshCw
              strokeWidth={1.7}
              className={`w-[13px] h-[13px] ${measuring ? 'animate-spin' : ''}`}
            />
            Atualizar
          </button>
        </div>

        {storageError && (
          <div role="alert" className={`${ERROR_BOX} mt-[12px]`}>
            {storageError}
          </div>
        )}

        {usage ? (
          <div className="py-[4px]">
            {sortUsageRows(usage.rows).map((row) => (
              <UsageLine
                key={row.id}
                label={PRIVACY_CATEGORY_LABELS[row.id]}
                count={formatItemCount(row.items)}
                bytes={row.bytes}
                totalBytes={usage.totalBytes}
              />
            ))}
            {usage.otherBytes > 0 && (
              <UsageLine
                label="Outros"
                count=""
                bytes={usage.otherBytes}
                totalBytes={usage.totalBytes}
              />
            )}
          </div>
        ) : measuring ? (
          <div className="p-[14px] flex flex-col gap-[8px]" aria-label="Medindo armazenamento">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[18px] rounded-[6px] bg-[var(--field)] animate-pulse" />
            ))}
          </div>
        ) : null}
      </section>

      <section className={CARD}>
        <div className="px-[14px] pt-[12px]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Exportar diagnóstico</h2>
          <p className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug">
            Gera um arquivo JSON com configurações e estatísticas para suporte. Segredos do Cofre
            nunca são incluídos e valores sensíveis são mascarados.
          </p>
        </div>
        <SettingRow title="Incluir histórico de chats">
          <Toggle
            checked={includeSessions}
            onChange={setIncludeSessions}
            disabled={exporting}
            ariaLabel="Incluir histórico de chats"
          />
        </SettingRow>
        <div className="flex items-center gap-[12px] px-[14px] pb-[12px]">
          <button type="button" className={BUTTON} disabled={exporting} onClick={handleExport}>
            {exporting ? 'Exportando…' : 'Exportar…'}
          </button>
          {exported && (
            <button
              type="button"
              onClick={handleShowExport}
              className="text-[12px] text-[var(--accent-text)] hover:underline"
            >
              Mostrar na pasta
            </button>
          )}
        </div>
        {exportError && (
          <div role="alert" className={ERROR_BOX}>
            {exportError}
          </div>
        )}
      </section>

      <section className={CARD}>
        <div className="px-[14px] py-[11px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Limpar dados</h2>
        </div>
        {runningAgents > 0 && (
          <div className="flex items-center gap-[8px] px-[14px] py-[9px] bg-[var(--amber-soft)] text-[12px] text-[var(--amber-text)]">
            <AlertTriangle strokeWidth={1.7} className="w-[14px] h-[14px] shrink-0" />
            {BLOCKED_HINT}
          </div>
        )}
        <div className="divide-y divide-[var(--line)]">
          {CLEARABLE.map(({ id }) => {
            const bytes = rowOf(id)?.bytes ?? 0
            const blocked = getPrivacyCategory(id).blockedWhileRunning && runningAgents > 0
            return (
              <SettingRow
                key={id}
                title={PRIVACY_CATEGORY_LABELS[id]}
                description={PRIVACY_CLEAR_CONSEQUENCES[id]}
              >
                <span className="font-mono text-[12px] text-[var(--muted)] whitespace-nowrap">
                  {usage ? formatBytes(bytes) : '…'}
                </span>
                <button
                  type="button"
                  disabled={!usage || bytes === 0 || blocked}
                  title={blocked ? BLOCKED_HINT : undefined}
                  onClick={() => setClearTarget(id)}
                  className="h-[30px] px-[12px] rounded-[7px] border border-[var(--red-line)] text-[12.5px] text-[var(--red-text)] hover:bg-[var(--red-soft)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Limpar…
                </button>
              </SettingRow>
            )
          })}
        </div>
        <p className="px-[14px] py-[10px] border-t border-[var(--line)] text-[11.5px] text-[var(--faint)]">
          Configurações, Cofre, Projetos, Agentes, Skills e Plugins não são apagados aqui.
        </p>
      </section>

      {clearTarget && (
        <PrivacyClearModal
          category={clearTarget}
          bytes={rowOf(clearTarget)?.bytes ?? 0}
          onClose={() => setClearTarget(null)}
          onCleared={handleCleared}
        />
      )}
    </>
  )
}
