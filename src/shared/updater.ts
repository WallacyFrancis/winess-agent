export type UpdaterStatus =
  | 'idle'
  | 'dev'
  | 'checking'
  | 'none'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error'

export interface UpdaterState {
  status: UpdaterStatus
  currentVersion: string
  latestVersion?: string
  releaseName?: string
  releaseNotes?: string
  manualOnly: boolean
  percent?: number
  bytesPerSecond?: number
  transferred?: number
  total?: number
  error?: string
  checkedAt?: string
}

export interface UpdaterActionResult {
  ok: boolean
  error?: string
}
