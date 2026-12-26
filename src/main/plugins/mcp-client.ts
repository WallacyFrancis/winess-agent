import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport, SseError } from '@modelcontextprotocol/sdk/client/sse.js'
import {
  getDefaultEnvironment,
  StdioClientTransport
} from '@modelcontextprotocol/sdk/client/stdio.js'
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError
} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { maskError, maskSecrets } from './mask'
import {
  AUTH_TOKEN_SECRET_KEY,
  type PluginAuthType,
  type PluginRecord,
  type PluginStatus,
  type PluginTestResult,
  type PluginTool,
  type PluginToolAccess,
  type PluginTransportType
} from './types'

export const DEFAULT_MCP_TIMEOUT_MS = 15000

export interface McpConnectionTarget {
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
  envNames?: string[]
  envValues?: Record<string, string>
  headerNames?: string[]
  headerValues?: Record<string, string>
  authType?: PluginAuthType
  tools?: PluginTool[]
}

export interface ConnectedMcpSession {
  client: Client
  transport: Transport
  close: () => Promise<void>
}

interface RawMcpTool {
  name: string
  description?: string
  annotations?: {
    readOnlyHint?: boolean
    destructiveHint?: boolean
  }
}

export function classifyToolAccess(annotations?: RawMcpTool['annotations']): PluginToolAccess {
  if (annotations?.readOnlyHint === true && annotations?.destructiveHint !== true) {
    return 'read'
  }
  return 'write'
}

export function mergeDiscoveredTools(
  discovered: RawMcpTool[],
  existingTools?: PluginTool[]
): PluginTool[] {
  const existingMap = new Map<string, PluginTool>()
  for (const t of existingTools || []) {
    existingMap.set(t.name, t)
  }

  return discovered.map((raw) => {
    const access = classifyToolAccess(raw.annotations)
    const prev = existingMap.get(raw.name)
    return {
      name: raw.name,
      description: raw.description,
      access,
      // Preserve user toggle on re-test; new read tools default true, write tools default false
      enabled: prev !== undefined ? prev.enabled : access === 'read'
    }
  })
}

function buildStdioEnv(
  target: McpConnectionTarget,
  secrets: Record<string, string>
): Record<string, string> {
  const env: Record<string, string> = {
    ...getDefaultEnvironment(),
    ...(target.envValues || {})
  }
  const allowedSecretKeys = new Set<string>(target.envNames || Object.keys(secrets))
  for (const [k, v] of Object.entries(secrets)) {
    if (k === AUTH_TOKEN_SECRET_KEY) continue
    if (allowedSecretKeys.size === 0 || allowedSecretKeys.has(k)) {
      env[k] = v
    }
  }
  return env
}

function buildHttpHeaders(
  target: McpConnectionTarget,
  secrets: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    ...(target.headerValues || {})
  }
  const allowedHeaderKeys = new Set<string>(target.headerNames || [])
  for (const [k, v] of Object.entries(secrets)) {
    if (k === AUTH_TOKEN_SECRET_KEY) continue
    if (allowedHeaderKeys.has(k)) {
      headers[k] = v
    }
  }
  if (target.authType === 'token' && secrets[AUTH_TOKEN_SECRET_KEY]) {
    const token = secrets[AUTH_TOKEN_SECRET_KEY]
    const hasAuthHeader = Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')
    if (!hasAuthHeader) {
      headers['Authorization'] = /^Bearer\s+/i.test(token) ? token : `Bearer ${token}`
    }
  }
  return headers
}

function extractHttpStatusCode(err: unknown, observedStatus?: number): number | undefined {
  if (err instanceof StreamableHTTPError && typeof err.code === 'number') {
    return err.code
  }
  if (err instanceof SseError && typeof err.code === 'number') {
    return err.code
  }
  if (err && typeof err === 'object') {
    const maybeCode = (err as { code?: unknown; status?: unknown }).code ??
      (err as { status?: unknown }).status
    if (typeof maybeCode === 'number' && maybeCode >= 100 && maybeCode < 600) {
      return maybeCode
    }
  }
  const msg = err instanceof Error ? err.message : String(err || '')
  const match = msg.match(/\bHTTP\s+(401|403|404|405|500|502|503)\b/i)
  if (match) return Number(match[1])
  if (observedStatus && observedStatus >= 400) return observedStatus
  return undefined
}

function formatReadableError(
  err: unknown,
  target: McpConnectionTarget,
  secrets: Record<string, string>,
  timeoutMs: number,
  observedStatus?: number
): { status: PluginStatus; error: string } {
  const httpStatus = extractHttpStatusCode(err, observedStatus)
  if (httpStatus === 401 || httpStatus === 403) {
    return {
      status: 'expired',
      error: `Autenticação expirada ou sem permissão (HTTP ${httpStatus}). Atualize o token e reconecte.`
    }
  }

  const rawMsg = maskError(err, secrets)
  const errCode = (err as { code?: string } | null)?.code

  if (rawMsg.includes('MCP_TIMEOUT')) {
    return {
      status: 'error',
      error: `Tempo limite esgotado (${Math.round(timeoutMs / 1000)}s) ao conectar ao servidor MCP.`
    }
  }

  if (errCode === 'ENOENT' || /\bENOENT\b/.test(rawMsg)) {
    const cmd = target.command || 'comando'
    return {
      status: 'error',
      error: `Comando não encontrado: "${cmd}". Verifique se o executável está instalado e no PATH.`
    }
  }

  if (errCode === 'EACCES' || /\bEACCES\b/.test(rawMsg)) {
    const cmd = target.command || 'comando'
    return {
      status: 'error',
      error: `Sem permissão para executar "${cmd}".`
    }
  }

  if (errCode === 'ECONNREFUSED' || /\bECONNREFUSED\b/.test(rawMsg)) {
    return {
      status: 'error',
      error: 'Conexão recusada pelo servidor remoto. Verifique se o serviço está ativo.'
    }
  }

  if (errCode === 'ENOTFOUND' || /\bENOTFOUND\b/.test(rawMsg)) {
    return {
      status: 'error',
      error: 'Endereço não encontrado (erro de DNS). Verifique a URL configurada.'
    }
  }

  if (/401|403|Unauthorized|Forbidden/i.test(rawMsg)) {
    return {
      status: 'expired',
      error: `Autenticação rejeitada pelo servidor (${rawMsg}). Atualize o token e reconecte.`
    }
  }

  return {
    status: 'error',
    error: rawMsg || 'Falha ao conectar ao servidor MCP.'
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('MCP_TIMEOUT')), timeoutMs)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function createHeaderInjectingFetch(
  headers: Record<string, string>,
  onStatus: (status: number) => void
): typeof fetch {
  return async (input, init) => {
    const mergedHeaders = new Headers(init?.headers || {})
    for (const [k, v] of Object.entries(headers)) {
      if (!mergedHeaders.has(k)) {
        mergedHeaders.set(k, v)
      }
    }
    const response = await fetch(input, {
      ...init,
      headers: mergedHeaders
    })
    onStatus(response.status)
    return response
  }
}

/**
 * Opens an MCP client connection for a plugin (stdio or http with SSE fallback).
 * Callers must invoke `session.close()` when done.
 */
export async function connectPluginClient(
  target: McpConnectionTarget,
  secrets: Record<string, string>,
  timeoutMs = DEFAULT_MCP_TIMEOUT_MS
): Promise<{ session: ConnectedMcpSession; getLastHttpStatus: () => number | undefined }> {
  let lastHttpStatus: number | undefined

  const makeClient = (): Client =>
    new Client(
      { name: 'winess-agent', version: '0.1.0' },
      { capabilities: {} }
    )

  if (target.type === 'stdio') {
    const command = (target.command || '').trim()
    if (!command) {
      throw new Error('Comando do servidor stdio não informado.')
    }

    const env = buildStdioEnv(target, secrets)
    const transport = new StdioClientTransport({
      command,
      args: target.args || [],
      env,
      stderr: 'pipe'
    })

    const stderrChunks: string[] = []
    if (transport.stderr) {
      transport.stderr.on('data', (chunk: Buffer | string) => {
        if (stderrChunks.length < 20) {
          stderrChunks.push(maskSecrets(chunk.toString(), secrets))
        }
      })
    }

    const client = makeClient()
    try {
      await withTimeout(client.connect(transport), timeoutMs)
    } catch (err) {
      await transport.close().catch(() => {})
      const stderrSummary = stderrChunks.join('').trim()
      if (stderrSummary && err instanceof Error && !err.message.includes('MCP_TIMEOUT')) {
        throw new Error(`${maskError(err, secrets)} (${stderrSummary.slice(0, 240)})`)
      }
      throw err
    }

    return {
      session: {
        client,
        transport,
        close: async () => {
          await client.close().catch(() => {})
          await transport.close().catch(() => {})
        }
      },
      getLastHttpStatus: () => lastHttpStatus
    }
  }

  // HTTP transport: StreamableHTTP first, fallback to SSE
  const rawUrl = (target.url || '').trim()
  if (!rawUrl) {
    throw new Error('URL do servidor HTTP não informada.')
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(rawUrl)
  } catch {
    throw new Error(`URL inválida: "${rawUrl}"`)
  }

  const headers = buildHttpHeaders(target, secrets)
  const customFetch = createHeaderInjectingFetch(headers, (status) => {
    lastHttpStatus = status
  })

  // 1. Try StreamableHTTPClientTransport
  const streamableTransport = new StreamableHTTPClientTransport(parsedUrl, {
    requestInit: { headers },
    fetch: customFetch
  })
  const streamableClient = makeClient()
  try {
    await withTimeout(streamableClient.connect(streamableTransport), timeoutMs)
    return {
      session: {
        client: streamableClient,
        transport: streamableTransport,
        close: async () => {
          await streamableClient.close().catch(() => {})
          await streamableTransport.close().catch(() => {})
        }
      },
      getLastHttpStatus: () => lastHttpStatus
    }
  } catch (streamableErr) {
    await streamableTransport.close().catch(() => {})
    const httpCode = extractHttpStatusCode(streamableErr, lastHttpStatus)
    // Do NOT fallback on 401/403 or timeout
    if (
      httpCode === 401 ||
      httpCode === 403 ||
      (streamableErr instanceof Error && streamableErr.message.includes('MCP_TIMEOUT'))
    ) {
      throw streamableErr
    }

    // 2. Fallback to SSEClientTransport
    lastHttpStatus = undefined
    const sseTransport = new SSEClientTransport(parsedUrl, {
      requestInit: { headers },
      fetch: customFetch
    })
    const sseClient = makeClient()
    try {
      await withTimeout(sseClient.connect(sseTransport), timeoutMs)
      return {
        session: {
          client: sseClient,
          transport: sseTransport,
          close: async () => {
            await sseClient.close().catch(() => {})
            await sseTransport.close().catch(() => {})
          }
        },
        getLastHttpStatus: () => lastHttpStatus
      }
    } catch (sseErr) {
      await sseTransport.close().catch(() => {})
      const sseHttpCode = extractHttpStatusCode(sseErr, lastHttpStatus)
      if (sseHttpCode === 401 || sseHttpCode === 403) {
        throw sseErr
      }
      throw streamableErr
    }
  }
}

/**
 * Tests connection to an MCP plugin, runs initialize + tools/list within timeoutMs,
 * classifies tools by readOnlyHint/destructiveHint, and masks all secrets in errors.
 */
export async function testPluginConnection(
  plugin: Pick<
    PluginRecord,
    'type' | 'command' | 'args' | 'url' | 'envNames' | 'envValues' | 'headerNames' | 'headerValues' | 'authType' | 'tools'
  > | McpConnectionTarget,
  secrets: Record<string, string>,
  timeoutMs = DEFAULT_MCP_TIMEOUT_MS
): Promise<PluginTestResult> {
  const startedAt = Date.now()
  let session: ConnectedMcpSession | null = null
  let getLastHttpStatus: () => number | undefined = () => undefined

  try {
    const connected = await connectPluginClient(plugin, secrets, timeoutMs)
    session = connected.session
    getLastHttpStatus = connected.getLastHttpStatus

    const remainingMs = Math.max(1000, timeoutMs - (Date.now() - startedAt))
    const listResponse = await withTimeout(session.client.listTools(), remainingMs)
    const rawTools = Array.isArray(listResponse?.tools) ? (listResponse.tools as RawMcpTool[]) : []
    const mergedTools = mergeDiscoveredTools(rawTools, plugin.tools)

    return {
      ok: true,
      status: 'connected',
      tools: mergedTools,
      testedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt
    }
  } catch (err) {
    const formatted = formatReadableError(err, plugin, secrets, timeoutMs, getLastHttpStatus())
    return {
      ok: false,
      status: formatted.status,
      error: formatted.error,
      testedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt
    }
  } finally {
    if (session) {
      await session.close().catch(() => {})
    }
  }
}
