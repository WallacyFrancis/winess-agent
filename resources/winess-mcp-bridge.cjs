#!/usr/bin/env node
'use strict'

const net = require('net')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const SOCKET_PATH =
  process.env.WINESS_BRIDGE_SOCK || path.join(os.homedir(), '.winess', 'run', 'bridge.sock')
const RUN_TOKEN = (process.env.WINESS_RUN_TOKEN || '').trim() || undefined

/**
 * Collect ancestor PIDs starting from process.pid up to PID 1 (max 32 hops).
 * On Linux reads /proc/<pid>/stat safely (handling spaces/parens in comm).
 * Falls back to `ps -o ppid= -p <pid>` on macOS/other POSIX systems.
 */
function getParentPid(pid) {
  if (!pid || pid <= 1) return 0
  if (process.platform === 'linux') {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const rparen = stat.lastIndexOf(')')
      if (rparen === -1) return 0
      const rest = stat.slice(rparen + 1).trim().split(/\s+/)
      // rest[0] is state, rest[1] is ppid
      const ppid = Number.parseInt(rest[1], 10)
      return Number.isFinite(ppid) && ppid > 0 ? ppid : 0
    } catch {
      return 0
    }
  }
  try {
    const out = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], {
      encoding: 'utf8',
      timeout: 1000,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const ppid = Number.parseInt(out.trim(), 10)
    return Number.isFinite(ppid) && ppid > 0 ? ppid : 0
  } catch {
    return 0
  }
}

function collectAncestorPids() {
  const pids = []
  const seen = new Set()
  let current = process.pid
  let hops = 0

  while (current && current > 1 && !seen.has(current) && hops < 32) {
    seen.add(current)
    pids.push(current)
    const next = current === process.pid && process.ppid ? process.ppid : getParentPid(current)
    if (!next || next === current) break
    current = next
    hops++
  }

  return pids
}

const ANCESTOR_PIDS = collectAncestorPids()

function writeJsonRpc(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

function writeResult(id, result) {
  writeJsonRpc({ jsonrpc: '2.0', id, result })
}

function writeError(id, code, message, data) {
  const error = { code, message }
  if (data !== undefined) {
    error.data = data
  }
  writeJsonRpc({ jsonrpc: '2.0', id, error })
}

/**
 * Send a single line-delimited JSON request to the Winess Electron main bridge socket
 * and wait for a single line-delimited JSON response.
 */
function queryBridgeSocket(method, params, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const reqId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    let buffer = ''

    const socket = net.createConnection(SOCKET_PATH)

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(new Error(`Bridge socket timeout after ${timeoutMs}ms`))
    }, timeoutMs)

    const finish = (err, resp) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.end()
        socket.destroy()
      } catch {
        // ignore
      }
      if (err) reject(err)
      else resolve(resp)
    }

    socket.on('connect', () => {
      const payload = {
        id: reqId,
        runToken: RUN_TOKEN,
        ancestorPids: ANCESTOR_PIDS,
        method,
        params: params || {}
      }
      socket.write(JSON.stringify(payload) + '\n')
    })

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      const nlIdx = buffer.indexOf('\n')
      if (nlIdx !== -1) {
        const line = buffer.slice(0, nlIdx).trim()
        if (!line) return
        try {
          const parsed = JSON.parse(line)
          finish(null, parsed)
        } catch (parseErr) {
          finish(new Error(`Invalid JSON from bridge socket: ${parseErr.message}`))
        }
      }
    })

    socket.on('error', (err) => {
      finish(err)
    })

    socket.on('close', () => {
      if (!settled) {
        const trimmed = buffer.trim()
        if (trimmed) {
          try {
            finish(null, JSON.parse(trimmed))
            return
          } catch {
            // fall through
          }
        }
        finish(new Error('Bridge socket closed before response'))
      }
    })
  })
}

async function handleRequest(msg) {
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined && msg.id !== null
  const id = msg.id
  const method = msg.method

  // Notifications have no id and require no response
  if (!hasId) {
    return
  }

  if (method === 'initialize') {
    const requestedVersion =
      msg.params && typeof msg.params.protocolVersion === 'string'
        ? msg.params.protocolVersion
        : '2024-11-05'
    writeResult(id, {
      protocolVersion: requestedVersion,
      capabilities: {
        tools: { listChanged: false }
      },
      serverInfo: {
        name: 'winess-mcp-bridge',
        version: '1.0.0'
      }
    })
    return
  }

  if (method === 'ping') {
    writeResult(id, {})
    return
  }

  if (method === 'tools/list') {
    try {
      const resp = await queryBridgeSocket('tools/list', msg.params || {}, 30000)
      if (resp && resp.error) {
        // On unauthorized/unidentified run, still return empty tools cleanly for tools/list
        writeResult(id, { tools: [] })
        return
      }
      const tools = resp && resp.result && Array.isArray(resp.result.tools) ? resp.result.tools : []
      writeResult(id, { tools })
    } catch {
      // If Winess app is not running or socket unavailable, expose zero tools
      writeResult(id, { tools: [] })
    }
    return
  }

  if (method === 'tools/call') {
    try {
      const resp = await queryBridgeSocket('tools/call', msg.params || {}, 120000)
      if (resp && resp.error) {
        writeError(
          id,
          typeof resp.error.code === 'number' ? resp.error.code : -32000,
          resp.error.message || 'Tool call failed',
          resp.error.data
        )
        return
      }
      if (resp && resp.result !== undefined) {
        writeResult(id, resp.result)
        return
      }
      writeError(id, -32603, 'Empty response from Winess bridge')
    } catch (err) {
      writeError(id, -32000, err instanceof Error ? err.message : 'Winess bridge unavailable')
    }
    return
  }

  if (method === 'resources/list') {
    writeResult(id, { resources: [] })
    return
  }

  if (method === 'prompts/list') {
    writeResult(id, { prompts: [] })
    return
  }

  writeError(id, -32601, `Method not found: ${method}`)
}

// Read newline-delimited JSON-RPC 2.0 from stdin
let stdinBuffer = ''
process.stdin.setEncoding('utf8')

process.stdin.on('data', (chunk) => {
  stdinBuffer += chunk
  let nlIdx
  while ((nlIdx = stdinBuffer.indexOf('\n')) !== -1) {
    const line = stdinBuffer.slice(0, nlIdx).trim()
    stdinBuffer = stdinBuffer.slice(nlIdx + 1)
    if (!line) continue

    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      writeError(null, -32700, 'Parse error')
      continue
    }

    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === 'object') {
          void handleRequest(item)
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      void handleRequest(parsed)
    }
  }
})

process.stdin.on('end', () => {
  process.exit(0)
})

process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))
