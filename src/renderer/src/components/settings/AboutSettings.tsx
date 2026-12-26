import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, ExternalLink, RefreshCw } from 'lucide-react'
import type { AboutInfoSnapshot, AboutPathId } from '../../../../shared/about'
import type { UpdaterActionResult, UpdaterState } from '../../../../shared/updater'
import type { AgentInfo, SettingsSectionId } from '../../types'
import { WinessLogo } from '../WinessLogo'
import {
  ABOUT_EXTERNAL_LINK_LABELS,
  ABOUT_PATH_META,
  AboutCliStatusKind,
  buildAboutCliRows,
  cleanAboutError,
  formatPlatformLabel,
  showAboutToast
} from './aboutUtils'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { formatHomePath, SETTINGS_SECTION_LABELS } from './settingsUtils'

export interface AboutSettingsProps {
  description: string
  agents: AgentInfo[]
  homeDir: string
  appVersion: string
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onRescanAgents: () => Promise<void>
  onSelectSection: (section: SettingsSectionId) => void
}

const CARD = 'bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden'
const BUTTON =
  'inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const ERROR_BOX =
  'mx-[14px] mb-[12px] px-[10px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]'

const STATUS_PILL_CLASS: Record<AboutCliStatusKind, string> = {
  active: 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]',
  exhausted: 'bg-[var(--amber-soft)] border-[var(--amber-line)] text-[var(--amber-text)]',
  disabled: 'bg-[var(--field)] border-[var(--fieldline)] text-[var(--muted)]',
  unavailable: 'bg-[var(--field)] border-[var(--fieldline)] text-[var(--faint)]'
}

export const AboutSettings: React.FC<AboutSettingsProps> = ({
  description,
  agents,
  homeDir,
  appVersion,
  saveState,
  lastSavedAt,
  onRescanAgents,
  onSelectSection
}) => {
  const [info, setInfo] = useState<AboutInfoSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [infoError, setInfoError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [copying, setCopying] = useState(false)
  const [rescanning, setRescanning] = useState(false)
  const [openingPath, setOpeningPath] = useState<AboutPathId | null>(null)
  const [updaterState, setUpdaterState] = useState<UpdaterState | null>(null)
  const [updaterBusy, setUpdaterBusy] = useState(false)
  const [updaterActionError, setUpdaterActionError] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const prevUpdaterStatusRef = useRef<UpdaterState['status'] | null>(null)

  const loadInfo = useCallback(async (): Promise<void> => {
    setLoading(true)
    setInfoError(null)
    try {
      const snapshot = await window.winessAPI.about.getInfo()
      setInfo(snapshot)
    } catch (err) {
      setInfoError(cleanAboutError(err, 'Não foi possível carregar as informações do ambiente.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadInfo()
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [loadInfo])

  useEffect(() => {
    let active = true
    const handleState = (next: UpdaterState): void => {
      if (!active) return
      if (
        prevUpdaterStatusRef.current === 'downloading' &&
        next.status === 'ready'
      ) {
        showAboutToast('Atualização pronta para instalar')
      }
      prevUpdaterStatusRef.current = next.status
      setUpdaterState(next)
      if (next.status !== 'error') {
        setUpdaterActionError(null)
      }
    }

    void window.winessAPI.updater
      .getState()
      .then(handleState)
      .catch((err) => {
        if (!active) return
        setUpdaterActionError(
          cleanAboutError(err, 'Não foi possível obter o estado de atualizações.')
        )
      })

    const unsubscribe = window.winessAPI.updater.onStatus(handleState)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const cliRows = useMemo(() => buildAboutCliRows(agents), [agents])
  const availableCount = useMemo(
    () => cliRows.filter((row) => row.statusKind !== 'unavailable').length,
    [cliRows]
  )

  const handleCopyDiagnostic = async (): Promise<void> => {
    setCopying(true)
    setActionError(null)
    try {
      const result = await window.winessAPI.about.copyDiagnostic()
      if (!result.ok) {
        setActionError(result.error || 'Não foi possível copiar o diagnóstico.')
        return
      }
      setCopied(true)
      showAboutToast('Diagnóstico copiado')
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false)
        copyTimerRef.current = null
      }, 2000)
    } catch (err) {
      setActionError(cleanAboutError(err, 'Não foi possível copiar o diagnóstico.'))
    } finally {
      setCopying(false)
    }
  }

  const handleRescan = async (): Promise<void> => {
    setRescanning(true)
    try {
      await onRescanAgents()
    } finally {
      setRescanning(false)
    }
  }

  const handleOpenPath = async (target: AboutPathId): Promise<void> => {
    setOpeningPath(target)
    setActionError(null)
    try {
      const result = await window.winessAPI.about.openPath({ target })
      if (!result.ok) {
        setActionError(result.error || 'Não foi possível abrir o caminho.')
      }
      await loadInfo()
    } catch (err) {
      setActionError(cleanAboutError(err, 'Não foi possível abrir o caminho.'))
    } finally {
      setOpeningPath(null)
    }
  }

  const handleOpenExternal = async (url: string): Promise<void> => {
    setActionError(null)
    try {
      const result = await window.winessAPI.about.openExternal({ url })
      if (!result.ok) {
        setActionError(result.error || 'Não foi possível abrir o link.')
      }
    } catch (err) {
      setActionError(cleanAboutError(err, 'Não foi possível abrir o link.'))
    }
  }

  const runUpdaterAction = async (
    action: () => Promise<UpdaterActionResult>,
    fallbackError: string
  ): Promise<void> => {
    setUpdaterBusy(true)
    setUpdaterActionError(null)
    try {
      const result = await action()
      if (!result.ok && result.error) {
        setUpdaterActionError(result.error)
      }
    } catch (err) {
      setUpdaterActionError(cleanAboutError(err, fallbackError))
    } finally {
      setUpdaterBusy(false)
    }
  }

  const displayVersion = info?.app.version || appVersion || '0.1.0'
  const displayName = info?.app.name || 'Winess Agent'
  const displayLicense = info?.app.license || 'MIT'
  const displayAuthor = info?.app.author || 'Winess'

  const effectiveUpdater: UpdaterState = updaterState ?? {
    status: info?.app.isPackaged === false ? 'dev' : 'idle',
    currentVersion: displayVersion,
    manualOnly: false
  }
  const downloadPercent = Math.round(effectiveUpdater.percent ?? 0)
  const downloadSpeedMb =
    typeof effectiveUpdater.bytesPerSecond === 'number' && effectiveUpdater.bytesPerSecond > 0
      ? `${(effectiveUpdater.bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s`
      : null
  const updaterErrorText =
    updaterActionError ||
    (effectiveUpdater.status === 'error'
      ? cleanAboutError(effectiveUpdater.error, 'Não foi possível verificar atualizações.')
      : null)

  const envRows = info
    ? [
        { label: 'Electron', value: info.environment.electron },
        { label: 'Chromium', value: info.environment.chrome },
        { label: 'Node.js', value: info.environment.node },
        { label: 'V8', value: info.environment.v8 },
        {
          label: 'Sistema operacional',
          value: formatPlatformLabel(
            info.environment.platform,
            info.environment.arch,
            info.environment.osRelease
          )
        },
        {
          label: 'Modo de execução',
          value: info.app.isPackaged ? 'Empacotado' : 'Desenvolvimento'
        }
      ]
    : []

  return (
    <>
      <SettingsHeader
        title={SETTINGS_SECTION_LABELS.about}
        description={description}
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      <section className={CARD}>
        <div className="p-[14px] flex items-center gap-[14px]">
          <div className="w-[44px] h-[44px] rounded-[10px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center shrink-0">
            <WinessLogo size={26} />
          </div>

          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold text-[var(--text)] leading-snug">
              {displayName}
            </div>
            <div className="text-[12px] text-[var(--muted)] mt-[2px]">
              Orquestrador local de múltiplos agentes e CLIs de IA
            </div>
            <div className="mt-[8px] flex flex-wrap items-center gap-[6px]">
              <span className="inline-flex items-center h-[20px] px-[8px] rounded-full bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[11px] text-[var(--text)]">
                v{displayVersion}
              </span>
              <span className="inline-flex items-center h-[20px] px-[8px] rounded-full bg-[var(--field)] border border-[var(--fieldline)] text-[11px] text-[var(--muted)]">
                Licença {displayLicense}
              </span>
              <span className="inline-flex items-center h-[20px] px-[8px] rounded-full bg-[var(--field)] border border-[var(--fieldline)] text-[11px] text-[var(--muted)]">
                Por {displayAuthor}
              </span>
            </div>
          </div>

          <button
            type="button"
            className={`${BUTTON} shrink-0`}
            disabled={copying}
            onClick={handleCopyDiagnostic}
          >
            {copied ? (
              <Check strokeWidth={1.7} className="w-[13px] h-[13px] text-[var(--green-text)]" />
            ) : (
              <Copy strokeWidth={1.7} className="w-[13px] h-[13px]" />
            )}
            {copied ? 'Copiado' : 'Copiar diagnóstico'}
          </button>
        </div>
      </section>

      <section className={CARD}>
        <div className="px-[14px] py-[11px] border-b border-[var(--line)] flex items-center gap-[10px]">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[8px]">
              <h2 className="text-[13px] font-semibold text-[var(--text)]">Atualizações</h2>
              {effectiveUpdater.status === 'dev' && (
                <span className="inline-flex items-center h-[20px] px-[8px] rounded-full border bg-[var(--field)] border-[var(--fieldline)] text-[11px] font-medium text-[var(--muted)]">
                  Desenvolvimento
                </span>
              )}
              {effectiveUpdater.status === 'none' && (
                <span className="inline-flex items-center h-[20px] px-[8px] rounded-full border bg-[var(--green-soft)] border-[var(--green-line)] text-[11px] font-medium text-[var(--green-text)]">
                  Atualizado
                </span>
              )}
              {effectiveUpdater.status === 'available' && (
                <span className="inline-flex items-center h-[20px] px-[8px] rounded-full border bg-[var(--amber-soft)] border-[var(--amber-line)] text-[11px] font-medium text-[var(--amber-text)]">
                  v{effectiveUpdater.latestVersion || '?'} disponível
                </span>
              )}
              {effectiveUpdater.status === 'ready' && (
                <span className="inline-flex items-center h-[20px] px-[8px] rounded-full border bg-[var(--green-soft)] border-[var(--green-line)] text-[11px] font-medium text-[var(--green-text)]">
                  Pronto para instalar
                </span>
              )}
            </div>
            <p className="text-[11.5px] text-[var(--muted)] mt-[1px]">
              {effectiveUpdater.status === 'dev'
                ? 'Atualizações automáticas funcionam apenas no aplicativo instalado.'
                : effectiveUpdater.status === 'none'
                  ? `Você está na versão mais recente (v${effectiveUpdater.currentVersion || displayVersion}).`
                  : effectiveUpdater.status === 'checking'
                    ? 'Verificando atualizações…'
                    : effectiveUpdater.status === 'available'
                      ? effectiveUpdater.manualOnly
                        ? 'Atualização manual necessária para macOS sem assinatura ou Linux (.deb).'
                        : `Nova versão v${effectiveUpdater.latestVersion || '?'} pronta para download.`
                      : effectiveUpdater.status === 'downloading'
                        ? `Baixando atualização… ${downloadPercent}%${downloadSpeedMb ? ` · ${downloadSpeedMb}` : ''}`
                        : effectiveUpdater.status === 'ready'
                          ? `Versão v${effectiveUpdater.latestVersion || '?'} baixada. Reinicie para concluir.`
                          : `Versão atual v${effectiveUpdater.currentVersion || displayVersion}`}
            </p>
          </div>

          <div className="flex items-center gap-[8px] shrink-0">
            {(effectiveUpdater.status === 'idle' ||
              effectiveUpdater.status === 'dev' ||
              effectiveUpdater.status === 'none' ||
              effectiveUpdater.status === 'checking') && (
              <button
                type="button"
                className={BUTTON}
                disabled={
                  updaterBusy ||
                  effectiveUpdater.status === 'dev' ||
                  effectiveUpdater.status === 'checking'
                }
                onClick={() =>
                  void runUpdaterAction(
                    () => window.winessAPI.updater.check(),
                    'Não foi possível verificar atualizações.'
                  )
                }
              >
                <RefreshCw
                  strokeWidth={1.7}
                  className={`w-[13px] h-[13px] ${effectiveUpdater.status === 'checking' ? 'animate-spin' : ''}`}
                />
                {effectiveUpdater.status === 'checking'
                  ? 'Verificando…'
                  : effectiveUpdater.status === 'none'
                    ? 'Verificar novamente'
                    : 'Verificar atualizações'}
              </button>
            )}

            {effectiveUpdater.status === 'available' &&
              (effectiveUpdater.manualOnly ? (
                <button
                  type="button"
                  className={BUTTON}
                  disabled={updaterBusy}
                  onClick={() =>
                    void runUpdaterAction(
                      () => window.winessAPI.updater.openReleases(),
                      'Não foi possível abrir a página de releases.'
                    )
                  }
                >
                  <ExternalLink strokeWidth={1.7} className="w-[13px] h-[13px]" />
                  Abrir releases
                </button>
              ) : (
                <button
                  type="button"
                  className={BUTTON}
                  disabled={updaterBusy}
                  onClick={() =>
                    void runUpdaterAction(
                      () => window.winessAPI.updater.download(),
                      'Não foi possível baixar a atualização.'
                    )
                  }
                >
                  <Download strokeWidth={1.7} className="w-[13px] h-[13px]" />
                  Baixar atualização
                </button>
              ))}

            {effectiveUpdater.status === 'ready' && (
              <button
                type="button"
                className={BUTTON}
                disabled={updaterBusy}
                onClick={() =>
                  void runUpdaterAction(
                    () => window.winessAPI.updater.install(),
                    'Não foi possível reiniciar para instalar.'
                  )
                }
              >
                <RefreshCw strokeWidth={1.7} className="w-[13px] h-[13px]" />
                Reiniciar e instalar
              </button>
            )}

            {effectiveUpdater.status === 'error' && (
              <>
                <button
                  type="button"
                  className={BUTTON}
                  disabled={updaterBusy}
                  onClick={() =>
                    void runUpdaterAction(
                      () => window.winessAPI.updater.check(),
                      'Não foi possível verificar atualizações.'
                    )
                  }
                >
                  <RefreshCw strokeWidth={1.7} className="w-[13px] h-[13px]" />
                  Tentar novamente
                </button>
                <button
                  type="button"
                  className={BUTTON}
                  disabled={updaterBusy}
                  onClick={() =>
                    void runUpdaterAction(
                      () => window.winessAPI.updater.openReleases(),
                      'Não foi possível abrir a página de releases.'
                    )
                  }
                >
                  <ExternalLink strokeWidth={1.7} className="w-[13px] h-[13px]" />
                  Abrir releases
                </button>
              </>
            )}
          </div>
        </div>

        {effectiveUpdater.status === 'downloading' && (
          <div className="px-[14px] py-[12px]">
            <div
              className="h-[6px] rounded-full bg-[var(--field)] border border-[var(--fieldline)] overflow-hidden"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={downloadPercent}
            >
              <div
                className="h-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${downloadPercent}%` }}
              />
            </div>
          </div>
        )}

        {updaterErrorText && (
          <div role="alert" className={`${ERROR_BOX} mt-[12px]`}>
            {updaterErrorText}
          </div>
        )}
      </section>

      <section className={CARD}>
        <div className="px-[14px] py-[11px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Ambiente</h2>
        </div>

        {infoError && (
          <div role="alert" className={`${ERROR_BOX} mt-[12px]`}>
            {infoError}
          </div>
        )}

        {info ? (
          <div className="divide-y divide-[var(--line)]">
            {envRows.map((row) => (
              <div
                key={row.label}
                className="px-[14px] py-[10px] flex items-center justify-between gap-4"
              >
                <span className="text-[12.5px] text-[var(--muted)]">{row.label}</span>
                <span className="font-mono text-[12px] text-[var(--text)] text-right">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        ) : loading ? (
          <div className="p-[14px] flex flex-col gap-[8px]" aria-label="Carregando ambiente">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[18px] rounded-[6px] bg-[var(--field)] animate-pulse" />
            ))}
          </div>
        ) : null}
      </section>

      <section className={CARD}>
        <div className="px-[14px] py-[11px] border-b border-[var(--line)] flex items-center gap-[10px]">
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">CLIs de IA detectados</h2>
            <p className="text-[11.5px] text-[var(--muted)] mt-[1px]">
              {availableCount} de {cliRows.length} disponíveis
            </p>
          </div>

          <button type="button" className={BUTTON} disabled={rescanning} onClick={handleRescan}>
            <RefreshCw
              strokeWidth={1.7}
              className={`w-[13px] h-[13px] ${rescanning ? 'animate-spin' : ''}`}
            />
            Verificar novamente
          </button>

          <button type="button" className={BUTTON} onClick={() => onSelectSection('models')}>
            Configurar
          </button>
        </div>

        <div className="divide-y divide-[var(--line)]">
          {cliRows.map((row) => (
            <div
              key={row.id}
              className="px-[14px] py-[10px] flex items-center justify-between gap-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-[8px] min-w-0">
                  <span className="text-[12.5px] font-medium text-[var(--text)] truncate">
                    {row.name}
                  </span>
                  <span className="font-mono text-[11.5px] text-[var(--muted)] shrink-0">
                    {row.command}
                  </span>
                </div>
                {row.resolvedPath && (
                  <div className="font-mono text-[11.5px] text-[var(--faint)] truncate mt-[2px]">
                    {formatHomePath(row.resolvedPath, homeDir)}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-[10px] shrink-0">
                <span className="font-mono text-[12px] text-[var(--muted)]">
                  {row.versionText}
                </span>
                <span
                  className={`inline-flex items-center h-[22px] px-[8px] rounded-full border text-[11px] font-medium ${STATUS_PILL_CLASS[row.statusKind]}`}
                >
                  {row.statusLabel}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={CARD}>
        <div className="px-[14px] py-[11px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Caminhos locais</h2>
        </div>

        {actionError && (
          <div role="alert" className={`${ERROR_BOX} mt-[12px]`}>
            {actionError}
          </div>
        )}

        <div className="divide-y divide-[var(--line)]">
          {(info?.paths ||
            (['winessDir', 'config', 'memory'] as const).map((id) => ({
              id,
              path: ABOUT_PATH_META[id].fallbackPath,
              exists: id === 'winessDir',
              kind: id === 'winessDir' ? ('directory' as const) : ('file' as const)
            }))).map((entry) => {
            const meta = ABOUT_PATH_META[entry.id]
            const displayPath = formatHomePath(entry.path, homeDir) || meta.fallbackPath
            const disabled =
              openingPath === entry.id || (entry.kind === 'file' && !entry.exists)
            return (
              <SettingRow
                key={entry.id}
                title={meta.title}
                description={
                  <span className="font-mono text-[11.5px]">
                    {displayPath}
                    {!entry.exists && (
                      <span className="text-[var(--faint)] font-sans"> (ausente)</span>
                    )}
                  </span>
                }
              >
                <button
                  type="button"
                  className={BUTTON}
                  disabled={disabled}
                  onClick={() => handleOpenPath(entry.id)}
                >
                  Abrir
                </button>
              </SettingRow>
            )
          })}
        </div>
      </section>

      {info && info.links.length > 0 && (
        <section className={CARD}>
          <div className="px-[14px] py-[11px] border-b border-[var(--line)]">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">Links</h2>
          </div>
          <div className="divide-y divide-[var(--line)]">
            {info.links.map((link) => (
              <SettingRow
                key={link.id}
                title={ABOUT_EXTERNAL_LINK_LABELS[link.id]}
                description={<span className="font-mono text-[11.5px]">{link.url}</span>}
              >
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => handleOpenExternal(link.url)}
                >
                  <ExternalLink strokeWidth={1.7} className="w-[13px] h-[13px]" />
                  Abrir
                </button>
              </SettingRow>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
