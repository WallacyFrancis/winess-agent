export function getDesktopFilePath(homeDir?: string): string
export function installDesktop(opts: {
  rootDir: string
  log?: (msg: string) => void
  warn?: (msg: string) => void
}): { launcherPath: string; desktopFilePath: string }
