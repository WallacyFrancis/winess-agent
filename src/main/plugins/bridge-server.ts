import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'
import { WINESS_DIR } from '../storage'
import { getCliBridgeRegistrations } from './bridge-registrar'
import { machineManager } from './machine'
import { maskError, safePluginLog } from './mask'
import {
  ConnectedMcpSession,
  connectPluginClient,
  DEFAULT_MCP_TIMEOUT_MS
} from './mcp-client'
import { resolvePluginsForRun } from './resolver'
import { pluginRunRegistry } from './run-registry'
import { secretVault } from './secrets'
import { pluginStorage } from './storage'
import type { PluginBridgeStatus, PluginRecord } from './types'

export const BRIDGE_RUN_DIR = path.join(WINESS_DIR, 'run')
export const BRIDGE_SOCKET_PATH = path.join(BRIDGE_RUN_DIR, 'bridge.sock')

const SESSION_IDLE_TTL_MS = 5 * 60 * 1000

interface BridgeSocketRequest {
  id?: string
  runToken?: string
  ancestorPids?: number[]
  method?: string
  params?: Record<string, unknown>
}

interface UpstreamMcpTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
}

interface PooledPluginSession {
  pluginId: string
  updatedAt: string
  session: ConnectedMcpSession
  getLastHttpStatus: () => number | undefined
  toolsByName?: Map<string, UpstreamMcpTool>
  lastUsedAt: number
}

function isAuthExpiredError(err: unknown, httpStatus?: number): boolean {
  if (httpStatus === 401 || httpStatus === 403) return true
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown; status?: unknown }).code ?? (err as { status?: unknown }).status
    if (code === 401 || code === 403) return true
  }
  const msg = err instanceof Error ? err.message : String(err || '')
  return /\b(401|403)\b|Unauthorized|Forbidden/i.test(msg)
}

export class PluginBridgeServer {
  private server: net.Server | null = null
  private running = false
  private lastError: string | undefined
  private sessionPool = new Map<string, PooledPluginSession>()
  private connectingPromises = new Map<string, Promise<PooledPluginSession>>()
  private idleTimer: ReturnType<typeof setInterval> | null = null
  private onPluginsChangedCallback?: (plugins: PluginRecord[]) => void

  setOnPluginsChanged(cb: (plugins: PluginRecord[]) => void): void {
    this.onPluginsChangedCallback = cb
  }

  private notifyPluginsChanged(): void {
    try {
      this.onPluginsChangedCallback?.(pluginStorage.listPlugins())
    } catch {
      // ignore
    }
  }

  private cleanupStaleSocket(): void {
    try {
      if (fs.existsSync(BRIDGE_SOCKET_PATH)) {
        fs.unlinkSync(BRIDGE_SOCKET_PATH)
      }
    } catch (err) {
      safePluginLog('warn', `[Winess Bridge] Failed to remove stale socket: ${maskError(err)}`)
    }
  }

  async start(): Promise<void> {
    if (this.running && this.server) return

    try {
      fs.mkdirSync(BRIDGE_RUN_DIR, { recursive: true, mode: 0o700 })
      try {
        fs.chmodSync(BRIDGE_RUN_DIR, 0o700)
      } catch {
        // ignore on platforms without POSIX chmod
      }
      this.cleanupStaleSocket()

      await new Promise<void>((resolve, reject) => {
        const srv = net.createServer((socket) => {
          this.handleClientSocket(socket)
        })

        srv.once('error', (err) => {
          this.lastError = maskError(err)
          this.running = false
          reject(err)
        })

        srv.listen(BRIDGE_SOCKET_PATH, () => {
          try {
            fs.chmodSync(BRIDGE_SOCKET_PATH, 0o600)
          } catch (chmodErr) {
            safePluginLog(
              'warn',
              `[Winess Bridge] Failed to chmod 0600 on bridge.sock: ${maskError(chmodErr)}`
            )
          }
          this.server = srv
          this.running = true
          this.lastError = undefined
          resolve()
        })
      })

      if (!this.idleTimer) {
        this.idleTimer = setInterval(() => {
          void this.evictIdleSessions()
        }, 60_000)
      }
    } catch (err) {
      this.lastError = maskError(err)
      this.running = false
      safePluginLog('error', `[Winess Bridge] Failed to start socket server: ${this.lastError}`)
    }
  }

  async stop(): Promise<void> {
    if (this.idleTimer) {
      clearInterval(this.idleTimer)
      this.idleTimer = null
    }

    await this.closeAllSessions()

    if (this.server) {
      const srv = this.server
      this.server = null
      this.running = false
      await new Promise<void>((resolve) => {
        try {
          srv.close(() => resolve())
        } catch {
          resolve()
        }
      })
    } else {
      this.running = false
    }

    this.cleanupStaleSocket()
  }

  async invalidatePluginSession(pluginId: string): Promise<void> {
    const existing = this.sessionPool.get(pluginId)
    if (existing) {
      this.sessionPool.delete(pluginId)
      await existing.session.close().catch(() => {})
    }
  }

  private async closeAllSessions(): Promise<void> {
    const entries = Array.from(this.sessionPool.values())
    this.sessionPool.clear()
    await Promise.all(entries.map((entry) => entry.session.close().catch(() => {})))
  }

  private async evictIdleSessions(): Promise<void> {
    const now = Date.now()
    for (const [pluginId, entry] of this.sessionPool.entries()) {
      if (now - entry.lastUsedAt > SESSION_IDLE_TTL_MS) {
        this.sessionPool.delete(pluginId)
        await entry.session.close().catch(() => {})
      }
    }
  }

  private async getOrCreateSession(
    plugin: PluginRecord,
    secrets: Record<string, string>
  ): Promise<PooledPluginSession> {
    const cached = this.sessionPool.get(plugin.id)
    if (cached && cached.updatedAt === plugin.updatedAt) {
      cached.lastUsedAt = Date.now()
      return cached
    }
    if (cached) {
      this.sessionPool.delete(plugin.id)
      await cached.session.close().catch(() => {})
    }

    const inflight = this.connectingPromises.get(plugin.id)
    if (inflight) {
      return inflight
    }

    const promise = (async (): Promise<PooledPluginSession> => {
      const { session, getLastHttpStatus } = await connectPluginClient(
        plugin,
        secrets,
        DEFAULT_MCP_TIMEOUT_MS
      )

      const pooled: PooledPluginSession = {
        pluginId: plugin.id,
        updatedAt: plugin.updatedAt,
        session,
        getLastHttpStatus,
        lastUsedAt: Date.now()
      }

      this.sessionPool.set(plugin.id, pooled)
      return pooled
    })()

    this.connectingPromises.set(plugin.id, promise)
    try {
      return await promise
    } finally {
      this.connectingPromises.delete(plugin.id)
    }
  }

  private markPluginExpired(plugin: PluginRecord, httpStatus?: number): void {
    const errorMsg = httpStatus
      ? `Autenticação expirada ou sem permissão (HTTP ${httpStatus}). Atualize o token e reconecte.`
      : 'Autenticação expirada ou sem permissão (HTTP 401/403). Atualize o token e reconecte.'

    pluginStorage.updatePluginRuntimeState(plugin.id, {
      status: 'expired',
      lastError: errorMsg,
      lastTestedAt: new Date().toISOString()
    })
    void this.invalidatePluginSession(plugin.id)
    this.notifyPluginsChanged()
  }

  private handleClientSocket(socket: net.Socket): void {
    let buffer = ''

    const sendResponse = (payload: Record<string, unknown>): void => {
      if (!socket.destroyed && socket.writable) {
        socket.write(`${JSON.stringify(payload)}\n`)
      }
    }

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8')
      let nlIdx: number
      while ((nlIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nlIdx).trim()
        buffer = buffer.slice(nlIdx + 1)
        if (!line) continue

        let req: BridgeSocketRequest
        try {
          req = JSON.parse(line) as BridgeSocketRequest
        } catch {
          sendResponse({
            id: null,
            error: { code: -32700, message: 'JSON inválido na requisição da ponte.' }
          })
          continue
        }

        void this.processRequest(req)
          .then((resp) => sendResponse(resp))
          .catch((err) => {
            sendResponse({
              id: req.id ?? null,
              error: { code: -32603, message: maskError(err) }
            })
          })
      }
    })

    socket.on('error', () => {
      // client disconnected
    })
  }

  private async processRequest(req: BridgeSocketRequest): Promise<Record<string, unknown>> {
    const id = req.id ?? null
    const method = req.method || ''

    const runCtx = pluginRunRegistry.resolve(req.runToken, req.ancestorPids)

    // Security invariant: when NO active Winess run is identified, expose ZERO tools and reject calls
    if (!runCtx) {
      if (method === 'tools/list') {
        return { id, result: { tools: [] } }
      }
      return {
        id,
        error: {
          code: -32001,
          message:
            'Execução Winess não identificada. Ferramentas MCP ficam ocultas fora de execuções ativas.'
        }
      }
    }

    const resolution = resolvePluginsForRun(runCtx)

    if (method === 'tools/list') {
      const mcpTools: Array<{
        name: string
        description?: string
        inputSchema: Record<string, unknown>
        annotations?: Record<string, unknown>
      }> = []

      // Fetch live tool schemas per allowed plugin (with graceful fallback to cached metadata)
      const schemasByPlugin = new Map<string, Map<string, UpstreamMcpTool>>()

      await Promise.all(
        resolution.allowedPlugins.map(async (plugin) => {
          const enabledTools = (plugin.tools || []).filter((t) => t.enabled)
          if (enabledTools.length === 0) return

          const secrets = secretVault.resolvePluginSecrets(plugin)
          try {
            const pooled = await this.getOrCreateSession(plugin, secrets)
            if (!pooled.toolsByName) {
              const listRes = await pooled.session.client.listTools()
              const map = new Map<string, UpstreamMcpTool>()
              for (const raw of (listRes?.tools || []) as UpstreamMcpTool[]) {
                map.set(raw.name, raw)
              }
              pooled.toolsByName = map
            }
            schemasByPlugin.set(plugin.id, pooled.toolsByName)
          } catch (err) {
            const existing = this.sessionPool.get(plugin.id)
            const httpStatus = existing?.getLastHttpStatus()
            if (isAuthExpiredError(err, httpStatus)) {
              this.markPluginExpired(plugin, httpStatus)
            } else {
              safePluginLog(
                'warn',
                `[Winess Bridge] Failed to load live schemas for "${plugin.name}": ${maskError(err, secrets)}`,
                secrets
              )
            }
          }
        })
      )

      for (const entry of resolution.tools) {
        // Re-check status in case a 401/403 just marked this plugin expired above
        const latest = pluginStorage.getPlugin(entry.pluginId)
        if (latest && latest.status === 'expired') continue

        const upstream = schemasByPlugin.get(entry.pluginId)?.get(entry.originalToolName)
        mcpTools.push({
          name: entry.exposedName,
          description: upstream?.description || entry.tool.description || `[${entry.plugin.name}] ${entry.originalToolName}`,
          inputSchema: upstream?.inputSchema || { type: 'object', properties: {} },
          ...(upstream?.annotations ? { annotations: upstream.annotations } : {})
        })
      }

      return { id, result: { tools: mcpTools } }
    }

    if (method === 'tools/call') {
      const toolName =
        req.params && typeof req.params.name === 'string' ? req.params.name.trim() : ''
      const args =
        req.params && req.params.arguments && typeof req.params.arguments === 'object'
          ? (req.params.arguments as Record<string, unknown>)
          : {}

      const resolvedTool = resolution.toolByExposedName.get(toolName)
      if (!resolvedTool && resolution.usePluginsPolicy === 'deny') {
        return {
          id,
          error: {
            code: -32602,
            message: 'Uso de ferramentas de plugins bloqueado nas Permissões do Winess.'
          }
        }
      }
      if (!resolvedTool && resolution.blockedWriteToolNames.has(toolName)) {
        return {
          id,
          error: {
            code: -32602,
            message:
              'Ferramenta de escrita bloqueada nas Permissões do Winess (plugins em "Perguntar" liberam apenas leitura).'
          }
        }
      }
      if (!resolvedTool) {
        return {
          id,
          error: {
            code: -32602,
            message: `Ferramenta "${toolName}" não encontrada ou não permitida para esta execução.`
          }
        }
      }

      const plugin = resolvedTool.plugin
      const secrets = secretVault.resolvePluginSecrets(plugin)

      let pooled: PooledPluginSession | undefined
      try {
        pooled = await this.getOrCreateSession(plugin, secrets)
        const result = await pooled.session.client.callTool({
          name: resolvedTool.originalToolName,
          arguments: args
        })
        pooled.lastUsedAt = Date.now()
        return { id, result }
      } catch (err) {
        const httpStatus = pooled?.getLastHttpStatus()
        if (isAuthExpiredError(err, httpStatus)) {
          this.markPluginExpired(plugin, httpStatus)
          return {
            id,
            error: {
              code: -32002,
              message: `Plugin "${plugin.name}" expirou (HTTP 401/403). Reconecte o plugin no Winess.`
            }
          }
        }

        // Evict possibly broken session so next call reconnects cleanly
        await this.invalidatePluginSession(plugin.id)
        const maskedErr = maskError(err, secrets)
        safePluginLog(
          'error',
          `[Winess Bridge] Tool call "${toolName}" failed: ${maskedErr}`,
          secrets
        )
        return {
          id,
          error: {
            code: -32000,
            message: maskedErr
          }
        }
      }
    }

    return {
      id,
      error: {
        code: -32601,
        message: `Método não suportado pela ponte: ${method}`
      }
    }
  }

  async getStatus(): Promise<PluginBridgeStatus> {
    const plugins = pluginStorage.listPlugins()
    const currentMachine = machineManager.getMachine()

    let activePluginCount = 0
    let activeToolCount = 0
    for (const p of plugins) {
      if (!p.enabled || p.status === 'expired') continue
      if (p.machineScope && p.machineScope !== 'all' && p.machineScope !== currentMachine.id) {
        continue
      }
      activePluginCount++
      activeToolCount += (p.tools || []).filter((t) => t.enabled).length
    }

    const clis = await getCliBridgeRegistrations()

    return {
      running: this.running,
      url: `unix://${BRIDGE_SOCKET_PATH}`,
      tokenConfigured: true,
      activePluginCount,
      activeToolCount,
      clis,
      lastError: this.lastError
    }
  }
}

export const pluginBridgeServer = new PluginBridgeServer()
