import type { IpcResult } from '../types'

interface DesktopApi {
  getSettings: () => Promise<IpcResult<any>>
  saveSettings: (patch: Record<string, unknown>) => Promise<IpcResult<any>>
  resetSettings: () => Promise<IpcResult<any>>
  quit: () => Promise<IpcResult<boolean>>
  openExternal: (url: string) => Promise<IpcResult<boolean>>
  openProjectFolder: () => Promise<IpcResult<boolean>>
  openLogsFolder: () => Promise<IpcResult<boolean>>
  chooseProject: () => Promise<IpcResult<string | null>>
  desktopLogs: (limit?: number) => Promise<IpcResult<string[]>>
  clearLogView: () => Promise<IpcResult<boolean>>
  notifyState: (state: string) => Promise<IpcResult<boolean>>
  apiGet: (endpoint: string) => Promise<IpcResult<any>>
  recordNotification: (kind: string, message: string, computer_id?: number | null) => Promise<IpcResult<boolean>>
  dockerCheck: () => Promise<IpcResult<any>>
  dockerProject: (projectPath?: string) => Promise<IpcResult<any>>
  dockerEnv: (projectPath?: string) => Promise<IpcResult<any>>
  dockerGenerateEnv: (projectPath?: string) => Promise<IpcResult<any>>
  dockerPorts: () => Promise<IpcResult<Record<string, boolean>>>
  dockerStatus: () => Promise<IpcResult<any>>
  dockerStart: () => Promise<IpcResult<any>>
  dockerStop: () => Promise<IpcResult<any>>
  dockerRestart: () => Promise<IpcResult<any>>
  dockerLogs: (service?: string, tail?: number) => Promise<IpcResult<string>>
  httpCheck: (url?: string) => Promise<IpcResult<any>>
  openWorkspace: (route?: string) => Promise<IpcResult<boolean>>
  openRemoteDesktop: (computerId: number) => Promise<IpcResult<boolean>>
  showMain: () => Promise<IpcResult<boolean>>
  onDockerOutput: (cb: (line: string) => void) => () => void
  onNavigate: (cb: (route: string) => void) => () => void
  onServiceState: (cb: (state: unknown) => void) => () => void
  onServiceCommand: (cb: (command: string) => void) => () => void
  onNavigateWeb: (cb: (route: string) => void) => () => void
  webviewPreloadPath: string
  setFullscreen: (value: boolean) => Promise<boolean>
  onHostFullscreen: (cb: (value: boolean) => void) => () => void
  setWindowSize: (width: number, height: number) => Promise<{ ok: boolean; error?: string }>
  onHostNotification: (cb: (payload: { kind: string; message: string }) => void) => () => void
}

declare global {
  interface Window { desktopApi?: DesktopApi }
}

export const api: DesktopApi = (() => {
  const bridge = window.desktopApi
  if (bridge) return bridge
  // Browser fallback for `npm run dev` without Electron: prevents crashes,
  // but desktop functions are unavailable until the app runs in Electron.
  const unavailable = async (): Promise<IpcResult<never>> => ({ ok: false, error: 'Desktop API недоступен. Запустите приложение через Electron.' })
  return new Proxy({} as DesktopApi, {
    get: () => unavailable,
  }) as DesktopApi
})()

export function unwrap<T>(result: IpcResult<T>): T {
  if (!result.ok) throw new Error(result.error || 'Ошибка запроса')
  return result.data as T
}
