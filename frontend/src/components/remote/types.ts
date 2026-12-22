import type { GuacState } from '@/hooks/useGuacamole'
import type { ConnectionTicket } from '@/types'

export type RemoteEngineId = 'guacamole' | 'rustdesk'

export const REMOTE_ENGINE_KEY = 'rw_remote_engine'

export interface RemoteMetrics {
  scale: number
  resolution: { width: number; height: number }
}

/** Imperative API every remote-view engine must expose to the page shell. */
export interface RemoteViewerHandle {
  sendChord(keysyms: number[]): void
  pasteText(text: string): void
  copyRemoteClipboard(): Promise<boolean>
  sendFile(file: File): void
}

export interface RemoteViewerProps {
  /** Guacamole needs a ticket; the RustDesk viewer ignores it. */
  ticket: ConnectionTicket | null
  canControl: boolean
  onState(state: GuacState, message?: string): void
  onRemoteClipboard(text: string): void
  onMetrics(metrics: RemoteMetrics): void
}

export function readRemoteEngine(): RemoteEngineId {
  try {
    return localStorage.getItem(REMOTE_ENGINE_KEY) === 'rustdesk' ? 'rustdesk' : 'guacamole'
  } catch {
    return 'guacamole'
  }
}

export function saveRemoteEngine(engine: RemoteEngineId): void {
  try { localStorage.setItem(REMOTE_ENGINE_KEY, engine) } catch { /* storage unavailable */ }
}
