import type { UpdaterState } from '../../../../shared/updater'

export type UpdateStage = 'available' | 'downloading' | 'ready'

export interface PendingUpdate {
  version: string
  stage: UpdateStage
  manualOnly: boolean
  percent?: number
}

export interface UpdateDismissal {
  version: string
  stage: UpdateStage
}

export type UpdateNoticeAction = 'download' | 'releases' | 'details'

export interface UpdateNoticeContent {
  message: string
  /** Separado da mensagem para ficar fora da região viva (leitores de tela). */
  progress?: string
  actionLabel: string
  action: UpdateNoticeAction
}

export interface UpdaterStatusSource {
  getState: () => Promise<UpdaterState>
  onStatus: (callback: (state: UpdaterState) => void) => () => void
}

const STAGES: readonly UpdateStage[] = ['available', 'downloading', 'ready']

export function nextPendingUpdate(
  prev: PendingUpdate | null,
  state: UpdaterState
): PendingUpdate | null {
  switch (state.status) {
    case 'available':
    case 'downloading':
    case 'ready': {
      const version = state.latestVersion || prev?.version
      if (!version) return prev
      const next: PendingUpdate = { version, stage: state.status, manualOnly: state.manualOnly }
      if (state.status === 'downloading') {
        next.percent = Math.round(state.percent ?? 0)
      }
      return next
    }
    case 'checking':
    case 'error':
    case 'idle':
      // Um download interrompido volta a ser oferecido.
      return prev?.stage === 'downloading'
        ? { version: prev.version, stage: 'available', manualOnly: prev.manualOnly }
        : prev
    case 'none':
    case 'dev':
      return null
  }
}

/**
 * Dispensar em `available`/`downloading` ainda deixa o aviso de `ready` aparecer uma vez;
 * dispensar em `ready` encerra os avisos daquela versão.
 */
export function isNoticeDismissed(
  pending: PendingUpdate,
  dismissal: UpdateDismissal | null
): boolean {
  if (!dismissal || dismissal.version !== pending.version) return false
  return dismissal.stage === 'ready' || pending.stage !== 'ready'
}

export function parseDismissal(raw: string | null): UpdateDismissal | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<UpdateDismissal> | null
    if (!value || typeof value.version !== 'string' || !value.version) return null
    const stage = STAGES.find((candidate) => candidate === value.stage)
    return stage ? { version: value.version, stage } : null
  } catch {
    return null
  }
}

export function getNoticeContent(pending: PendingUpdate): UpdateNoticeContent {
  const version = `v${pending.version}`
  switch (pending.stage) {
    case 'available':
      return pending.manualOnly
        ? {
            message: `Nova versão ${version} disponível para instalação manual`,
            actionLabel: 'Abrir releases',
            action: 'releases'
          }
        : {
            message: `Nova versão ${version} disponível`,
            actionLabel: 'Baixar',
            action: 'download'
          }
    case 'downloading':
      return {
        message: `Baixando ${version}…`,
        progress: `${pending.percent ?? 0}%`,
        actionLabel: 'Ver detalhes',
        action: 'details'
      }
    case 'ready':
      return {
        message: `Atualização ${version} pronta para instalar`,
        actionLabel: 'Ver e instalar',
        action: 'details'
      }
  }
}

/** Ponto persistente (Header, Sidebar e menu de Configurações). Ignora a dispensa. */
export function getUpdateBadge(pending: PendingUpdate): { label: string; dotClass: string } {
  const ready = pending.stage === 'ready'
  return {
    label: `atualização v${pending.version} ${ready ? 'pronta' : 'disponível'}`,
    dotClass: ready ? 'bg-[var(--green)]' : 'bg-[var(--accent)]'
  }
}

/**
 * Assina antes de pedir o snapshot e o descarta se um evento (mais novo) já tiver chegado.
 */
export function subscribeUpdaterStatus(
  source: UpdaterStatusSource,
  onState: (state: UpdaterState) => void
): () => void {
  let active = true
  let receivedEvent = false
  const unsubscribe = source.onStatus((state) => {
    if (!active) return
    receivedEvent = true
    onState(state)
  })
  void source
    .getState()
    .then((state) => {
      if (active && !receivedEvent) onState(state)
    })
    .catch((err) => {
      console.warn('[Winess Updater] Falha ao obter o estado de atualizações:', err)
    })
  return () => {
    active = false
    unsubscribe()
  }
}
