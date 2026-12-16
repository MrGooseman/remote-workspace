import { contextBridge, ipcRenderer } from 'electron'
import type { IpcResult } from './ipc/handlers'

export type DesktopApi = {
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
  onDockerOutput: (callback: (line: string) => void) => () => void
  onNavigate: (callback: (route: string) => void) => () => void
  onServiceState: (callback: (state: unknown) => void) => () => void
  onServiceCommand: (callback: (command: string) => void) => () => void
  onNavigateWeb: (callback: (route: string) => void) => () => void
  webviewPreloadPath: string
  setFullscreen: (value: boolean) => Promise<boolean>
  onHostFullscreen: (callback: (value: boolean) => void) => () => void
  setWindowSize: (width: number, height: number) => Promise<{ ok: boolean; error?: string }>
  onHostNotification: (callback: (payload: { kind: string; message: string }) => void) => () => void
}

const api: DesktopApi = {
  getSettings: () => ipcRenderer.invoke('app:getSettings'),
  saveSettings: (patch) => ipcRenderer.invoke('app:saveSettings', patch),
  resetSettings: () => ipcRenderer.invoke('app:resetSettings'),
  quit: () => ipcRenderer.invoke('app:quit'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  openProjectFolder: () => ipcRenderer.invoke('app:openProjectFolder'),
  openLogsFolder: () => ipcRenderer.invoke('app:openLogsFolder'),
  chooseProject: () => ipcRenderer.invoke('app:chooseProject'),
  desktopLogs: (limit) => ipcRenderer.invoke('app:desktopLogs', { limit }),
  clearLogView: () => ipcRenderer.invoke('app:clearLogView'),
  notifyState: (state) => ipcRenderer.invoke('app:notifyState', state),
  apiGet: (endpoint) => ipcRenderer.invoke('app:apiGet', { path: endpoint }),
  recordNotification: (kind, message, computer_id) => ipcRenderer.invoke('app:notificationsRecord', { kind, message, computer_id }),
  dockerCheck: () => ipcRenderer.invoke('docker:check'),
  dockerProject: (projectPath) => ipcRenderer.invoke('docker:project', { projectPath }),
  dockerEnv: (projectPath) => ipcRenderer.invoke('docker:env', { projectPath }),
  dockerGenerateEnv: (projectPath) => ipcRenderer.invoke('docker:generateEnv', { projectPath }),
  dockerPorts: () => ipcRenderer.invoke('docker:ports'),
  dockerStatus: () => ipcRenderer.invoke('docker:status'),
  dockerStart: () => ipcRenderer.invoke('docker:start'),
  dockerStop: () => ipcRenderer.invoke('docker:stop'),
  dockerRestart: () => ipcRenderer.invoke('docker:restart'),
  dockerLogs: (service, tail) => ipcRenderer.invoke('docker:logs', { service, tail }),
  httpCheck: (url) => ipcRenderer.invoke('service:httpCheck', { url }),
  openWorkspace: (route) => ipcRenderer.invoke('window:openWorkspace', { route }),
  openRemoteDesktop: (computerId) => ipcRenderer.invoke('window:openRemoteDesktop', { computerId }),
  showMain: () => ipcRenderer.invoke('window:showMain'),
  onDockerOutput: (callback) => {
    const listener = (_: unknown, line: string) => callback(line)
    ipcRenderer.on('docker:output', listener)
    return () => ipcRenderer.removeListener('docker:output', listener)
  },
  onNavigate: (callback) => {
    const listener = (_: unknown, route: string) => callback(route)
    ipcRenderer.on('navigate', listener)
    return () => ipcRenderer.removeListener('navigate', listener)
  },
  onServiceState: (callback) => {
    const listener = (_: unknown, state: unknown) => callback(state)
    ipcRenderer.on('service:state', listener)
    return () => ipcRenderer.removeListener('service:state', listener)
  },
  onServiceCommand: (callback) => {
    const listener = (_: unknown, command: string) => callback(command)
    ipcRenderer.on('service:command', listener)
    return () => ipcRenderer.removeListener('service:command', listener)
  },
  onNavigateWeb: (callback) => {
    const listener = (_: unknown, route: string) => callback(route)
    ipcRenderer.on('navigate-web', listener)
    return () => ipcRenderer.removeListener('navigate-web', listener)
  },
  // Sandboxed preload has no __dirname/path; main process provides the path.
  webviewPreloadPath: ipcRenderer.sendSync('app:getPreloadPath') as string,
  setFullscreen: (value) => ipcRenderer.invoke('window:setFullscreen', !!value),
  setWindowSize: (width, height) => ipcRenderer.invoke('window:setSize', { width, height }),
  onHostNotification: (callback) => {
    const listener = (_: unknown, payload: { kind: string; message: string }) => callback(payload)
    ipcRenderer.on('host:notification', listener)
    return () => ipcRenderer.removeListener('host:notification', listener)
  },
  onHostFullscreen: (callback) => {
    const listener = (_: unknown, value: boolean) => callback(value)
    ipcRenderer.on('host:fullscreen', listener)
    return () => ipcRenderer.removeListener('host:fullscreen', listener)
  },
}

contextBridge.exposeInMainWorld('desktopApi', api)
