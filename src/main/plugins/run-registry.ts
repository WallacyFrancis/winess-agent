import { randomBytes } from 'crypto'

export type RunContextSource = 'chat' | 'project-chat' | 'agent' | 'routine' | 'kanban'

export interface SkippedPluginNotice {
  pluginId: string
  pluginName: string
  reason: string
  machineName?: string
}

export interface ActiveRunContext {
  runToken: string
  pid?: number
  agentId?: string
  projectId?: string
  source: RunContextSource
  createdAt: number
  /** Callback to append a log/notice line to the active run's execution log without failing it */
  onLog?: (message: string) => void
  /** Track already-logged skipped plugin IDs so each skip is recorded once per run */
  loggedSkippedPluginIds: Set<string>
}

export class PluginRunRegistry {
  private byToken = new Map<string, ActiveRunContext>()
  private byPid = new Map<number, ActiveRunContext>()

  generateToken(): string {
    return randomBytes(12).toString('hex')
  }

  register(params: {
    runToken?: string
    pid?: number
    agentId?: string | null
    projectId?: string | null
    source: RunContextSource
    onLog?: (message: string) => void
  }): ActiveRunContext {
    const runToken = params.runToken || this.generateToken()
    const ctx: ActiveRunContext = {
      runToken,
      pid: params.pid,
      agentId: params.agentId || undefined,
      projectId: params.projectId || undefined,
      source: params.source,
      createdAt: Date.now(),
      onLog: params.onLog,
      loggedSkippedPluginIds: new Set<string>()
    }

    this.byToken.set(runToken, ctx)
    if (typeof params.pid === 'number' && params.pid > 0) {
      this.byPid.set(params.pid, ctx)
    }

    return ctx
  }

  attachPid(runToken: string, pid?: number): void {
    if (typeof pid !== 'number' || pid <= 0) return
    const ctx = this.byToken.get(runToken)
    if (!ctx) return
    if (ctx.pid && ctx.pid !== pid) {
      this.byPid.delete(ctx.pid)
    }
    ctx.pid = pid
    this.byPid.set(pid, ctx)
  }

  unregister(runToken: string): void {
    const ctx = this.byToken.get(runToken)
    if (!ctx) return
    this.byToken.delete(runToken)
    if (ctx.pid !== undefined) {
      const pidCtx = this.byPid.get(ctx.pid)
      if (pidCtx && pidCtx.runToken === runToken) {
        this.byPid.delete(ctx.pid)
      }
    }
  }

  resolve(runToken?: string, ancestorPids?: number[]): ActiveRunContext | null {
    if (runToken && runToken.trim()) {
      const byTok = this.byToken.get(runToken.trim())
      if (byTok) return byTok
    }

    if (Array.isArray(ancestorPids) && ancestorPids.length > 0) {
      for (const pid of ancestorPids) {
        if (typeof pid === 'number' && pid > 0) {
          const byP = this.byPid.get(pid)
          if (byP) return byP
        }
      }
    }

    return null
  }

  recordSkippedPlugin(ctx: ActiveRunContext, notice: SkippedPluginNotice): void {
    if (ctx.loggedSkippedPluginIds.has(notice.pluginId)) return
    ctx.loggedSkippedPluginIds.add(notice.pluginId)
    const line = `[Winess Plugins] Plugin "${notice.pluginName}" ignorado nesta execução: ${notice.reason}`
    console.info(line)
    try {
      ctx.onLog?.(line)
    } catch {
      // ignore logger errors
    }
  }

  listActive(): ActiveRunContext[] {
    return Array.from(this.byToken.values())
  }

  clear(): void {
    this.byToken.clear()
    this.byPid.clear()
  }
}

export const pluginRunRegistry = new PluginRunRegistry()
