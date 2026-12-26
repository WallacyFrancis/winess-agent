import type { BrowserWindow, Event, MessageBoxOptions, MessageBoxReturnValue } from 'electron'
import { agentExecutionService } from '../agents/executor'
import { agentScheduler } from '../agents/scheduler'
import { agentRunner } from '../runner'

/**
 * Conta execuções ativas deduplicadas entre AgentExecutionService e AgentRunner.
 * Chats com agente especialista compartilham o mesmo requestId/runId nos dois serviços.
 */
export function countUniqueActiveExecutions(
  agentRunIds: readonly string[],
  runnerProcessIds: readonly string[]
): number {
  return new Set<string>([...agentRunIds, ...runnerProcessIds]).size
}

export function getRunningAgentsCount(): number {
  return countUniqueActiveExecutions(
    agentExecutionService.getActiveRunIds(),
    agentRunner.getActiveProcessIds()
  )
}

export function shutdownRunningAgents(): void {
  agentScheduler.shutdown()
  agentRunner.shutdownAll()
}

export interface QuitGuardDeps {
  getMainWindow: () => BrowserWindow | null
  getConfirmQuitEnabled: () => boolean
  getRunningCount: () => number
  shutdownAgents: () => void
  requestQuit: () => void
}

async function showConfirmQuitDialog(
  win: BrowserWindow | null,
  options: MessageBoxOptions
): Promise<MessageBoxReturnValue> {
  // Carregamento sob demanda de electron para manter o módulo importável em testes Node puros
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { dialog } = require('electron') as typeof import('electron')
  if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
    return dialog.showMessageBox(win, options)
  }
  return dialog.showMessageBox(options)
}

export class QuitGuard {
  private deps: QuitGuardDeps
  private quitting = false
  private confirmedQuit = false
  private promptInFlight = false

  constructor(deps: QuitGuardDeps) {
    this.deps = deps
  }

  configure(deps: Partial<QuitGuardDeps>): void {
    this.deps = { ...this.deps, ...deps }
  }

  isQuitting(): boolean {
    return this.quitting
  }

  markQuitting(): void {
    this.quitting = true
  }

  resetQuitting(): void {
    this.quitting = false
    this.confirmedQuit = false
  }

  shouldPromptBeforeClose(): boolean {
    return !this.quitting && this.deps.getConfirmQuitEnabled() && this.deps.getRunningCount() > 0
  }

  handleBeforeQuit(event: Event): void {
    if (this.confirmedQuit) {
      this.quitting = true
      return
    }

    if (this.promptInFlight) {
      event.preventDefault()
      return
    }

    const count = this.deps.getRunningCount()
    if (!this.deps.getConfirmQuitEnabled() || count === 0) {
      this.quitting = true
      return
    }

    event.preventDefault()
    void this.promptAndQuit(count)
  }

  private async promptAndQuit(initialCount: number): Promise<void> {
    this.promptInFlight = true
    try {
      const win = this.deps.getMainWindow()
      const { response } = await showConfirmQuitDialog(win, {
        type: 'warning',
        title: 'Confirmar saída',
        message: `Há ${initialCount} agente(s) em execução. Sair mesmo assim?`,
        detail: 'As execuções em andamento serão interrompidas ao fechar o Winess Agent.',
        buttons: ['Sair', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })

      if (response === 0) {
        this.confirmedQuit = true
        this.quitting = true
        this.deps.shutdownAgents()
        this.deps.requestQuit()
      } else {
        this.confirmedQuit = false
        this.quitting = false
      }
    } catch (err) {
      console.warn('[Winess QuitGuard] Falha ao exibir diálogo de confirmação de saída:', err)
      this.confirmedQuit = false
      this.quitting = false
    } finally {
      this.promptInFlight = false
    }
  }
}

export const quitGuard = new QuitGuard({
  getMainWindow: () => null,
  getConfirmQuitEnabled: () => true,
  getRunningCount: getRunningAgentsCount,
  shutdownAgents: shutdownRunningAgents,
  requestQuit: () => {}
})
