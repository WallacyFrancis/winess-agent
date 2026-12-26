import { randomBytes } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { Settings } from 'electron'
import type { GeneralSettings } from '../../renderer/src/types'

export interface AutostartDesktopEntryOptions {
  execPath: string
  startMinimized: boolean
  extraArgs?: string[]
}

export interface AutostartRuntimeOptions {
  platform?: NodeJS.Platform
  homeDir?: string
  xdgConfigHome?: string
  execPath?: string
  isPackaged?: boolean
  appPath?: string
  setLoginItemSettings?: (settings: Settings) => void
}

const DESKTOP_EXEC_SPECIAL_CHARS = /[\s"'\\$`<>~|&;*?#()]/
const DESKTOP_EXEC_FORBIDDEN_CHARS = /[\r\n\0]/

/**
 * Resolve o caminho do arquivo .desktop de autostart seguindo a especificação XDG.
 * Conforme a XDG Base Directory Spec, valores relativos ou inválidos em XDG_CONFIG_HOME
 * são ignorados em favor de ~/.config.
 */
export function getAutostartDesktopPath(
  homeDir: string = os.homedir(),
  xdgConfigHome: string | undefined = process.env.XDG_CONFIG_HOME
): string {
  if (typeof xdgConfigHome === 'string') {
    const trimmed = xdgConfigHome.trim()
    if (
      trimmed.length > 0 &&
      !DESKTOP_EXEC_FORBIDDEN_CHARS.test(trimmed) &&
      path.isAbsolute(trimmed)
    ) {
      return path.join(trimmed, 'autostart', 'winess-agent.desktop')
    }
  }
  return path.join(homeDir, '.config', 'autostart', 'winess-agent.desktop')
}

/**
 * Escapa um argumento para a chave Exec conforme a Freedesktop Desktop Entry Spec.
 * Rejeita caracteres de controle (\r, \n, \0) para impedir injeção de novas chaves INI.
 */
export function quoteDesktopExecArg(arg: string): string {
  if (DESKTOP_EXEC_FORBIDDEN_CHARS.test(arg)) {
    throw new Error(
      'Argumento inválido para entrada .desktop: caracteres de controle (\\r, \\n, \\0) não são permitidos.'
    )
  }
  const percentEscaped = arg.replace(/%/g, '%%')
  if (!DESKTOP_EXEC_SPECIAL_CHARS.test(percentEscaped)) {
    return percentEscaped
  }
  const quoted = percentEscaped.replace(/([\\"$`])/g, '\\$1')
  return `"${quoted}"`
}

/**
 * Monta o conteúdo completo do arquivo XDG autostart winess-agent.desktop.
 */
export function buildAutostartDesktopEntry(options: AutostartDesktopEntryOptions): string {
  if (
    typeof options.execPath !== 'string' ||
    options.execPath.trim().length === 0 ||
    DESKTOP_EXEC_FORBIDDEN_CHARS.test(options.execPath)
  ) {
    throw new Error(
      'Caminho de executável inválido para entrada .desktop: valor vazio ou com caracteres de controle (\\r, \\n, \\0).'
    )
  }

  const tokens = [
    options.execPath,
    ...(options.extraArgs || []),
    ...(options.startMinimized ? ['--hidden'] : [])
  ]
  const execLine = tokens.map(quoteDesktopExecArg).join(' ')

  return (
    [
      '[Desktop Entry]',
      'Type=Application',
      'Version=1.0',
      'Name=Winess Agent',
      'Comment=Winess Agent - Desktop Multi-Agent Development Harness',
      `Exec=${execLine}`,
      'Icon=winess-agent',
      'StartupWMClass=winess-agent',
      'Terminal=false',
      'Categories=Development;',
      'X-GNOME-Autostart-enabled=true'
    ].join('\n') + '\n'
  )
}

function resolveAutostartExecPath(runtimeExecPath?: string): string {
  if (runtimeExecPath) {
    return runtimeExecPath
  }

  const envAppImage = process.env.APPIMAGE
  if (
    typeof envAppImage === 'string' &&
    envAppImage.length > 0 &&
    !DESKTOP_EXEC_FORBIDDEN_CHARS.test(envAppImage) &&
    path.isAbsolute(envAppImage)
  ) {
    try {
      if (fs.statSync(envAppImage).isFile()) {
        return envAppImage
      }
    } catch {
      // APPIMAGE ausente ou inacessível — faz fallback seguro para process.execPath
    }
  }

  return process.execPath
}

/**
 * Aplica a configuração de inicialização com o sistema de forma idempotente.
 * - Linux: cria, atualiza atomicamente ou remove ~/.config/autostart/winess-agent.desktop.
 * - Windows / macOS: delega para setLoginItemSettings (nunca chamado no Linux).
 */
export function applyAutostart(
  settings: Pick<GeneralSettings, 'openAtLogin' | 'startMinimized'>,
  runtime?: AutostartRuntimeOptions
): void {
  const platform = runtime?.platform ?? process.platform
  const execPath = resolveAutostartExecPath(runtime?.execPath)

  if (platform === 'linux') {
    const desktopPath = getAutostartDesktopPath(runtime?.homeDir, runtime?.xdgConfigHome)

    if (settings.openAtLogin) {
      const extraArgs =
        runtime?.isPackaged === false && runtime.appPath ? [runtime.appPath] : []
      const content = buildAutostartDesktopEntry({
        execPath,
        startMinimized: settings.startMinimized,
        extraArgs
      })

      fs.mkdirSync(path.dirname(desktopPath), { recursive: true, mode: 0o700 })

      let existingStat: fs.Stats | null = null
      try {
        existingStat = fs.lstatSync(desktopPath)
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | null)?.code
        if (code !== 'ENOENT') {
          throw err
        }
      }

      if (existingStat) {
        if (existingStat.isSymbolicLink()) {
          throw new Error(
            `Recusado substituir entrada de autostart porque o destino é um symlink: ${desktopPath}`
          )
        }
        if (existingStat.isFile()) {
          try {
            const existing = fs.readFileSync(desktopPath, 'utf-8')
            if (existing === content) {
              return
            }
          } catch {
            // Se falhar ao ler o arquivo existente, reescreve atomicamente abaixo
          }
        }
      }

      const tmpPath = `${desktopPath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
      let tmpCreated = false
      try {
        fs.writeFileSync(tmpPath, content, { encoding: 'utf-8', mode: 0o644, flag: 'wx' })
        tmpCreated = true
        fs.renameSync(tmpPath, desktopPath)
        tmpCreated = false
      } finally {
        if (tmpCreated) {
          try {
            fs.unlinkSync(tmpPath)
          } catch {
            // Ignora erro caso o arquivo temporário já não exista
          }
        }
      }
      return
    }

    let targetStat: fs.Stats | null = null
    try {
      targetStat = fs.lstatSync(desktopPath)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (code === 'ENOENT') {
        return
      }
      throw err
    }

    if (targetStat.isSymbolicLink()) {
      throw new Error(
        `Recusado remover entrada de autostart porque o destino é um symlink: ${desktopPath}`
      )
    }

    try {
      fs.unlinkSync(desktopPath)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT') {
        throw err
      }
    }
    return
  }

  if (platform === 'win32') {
    runtime?.setLoginItemSettings?.({
      openAtLogin: settings.openAtLogin,
      path: execPath,
      args: settings.startMinimized ? ['--hidden'] : []
    })
    return
  }

  if (platform === 'darwin') {
    runtime?.setLoginItemSettings?.({
      openAtLogin: settings.openAtLogin,
      openAsHidden: settings.startMinimized
    })
  }
}
