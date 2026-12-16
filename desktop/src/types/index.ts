export interface DesktopSettings {
  appName: string
  theme: 'light' | 'dark'
  language: 'ru' | 'en'
  role: 'admin' | 'user'
  launchAtLogin: boolean
  minimizeToTray: boolean
  closeBehavior: 'tray' | 'quit' | 'ask'
  notifications: boolean
  projectPath: string
  composePath: string
  serviceUrl: string
  backendUrl: string
  frontendUrl: string
  remoteHost: string
  remotePort: number
  windowSize: string
  fullscreenOnConnect: boolean
  defaultScale: number
  autoReconnect: boolean
  httpsEnabled: boolean
  wizardCompleted: boolean
  lastServiceState: string
}

export interface IpcResult<T = unknown> { ok: boolean; data?: T; error?: string }

export interface DockerCheck {
  installed: boolean
  engine: boolean
  compose: boolean
  dockerVersion: string
  composeVersion: string
  bin: string
  error?: string
}

export interface ContainerInfo {
  name: string
  service: string
  state: string
  status: string
  health: string
  ports: string
}

export interface ServiceStatus {
  state: 'stopped' | 'running' | 'starting' | 'error' | 'unknown'
  containers: ContainerInfo[]
  docker: DockerCheck
  checkedAt: string
  error?: string
  external?: boolean
}

export interface EnvCheck {
  exists: boolean
  missing: string[]
  templateExists: boolean
  secretsStatus: Record<string, 'ok' | 'missing' | 'placeholder'>
}

export interface Computer { id: number; name: string; host: string; port: number; protocol: string; status: string; screen_width?: number | null; screen_height?: number | null; screen_preset?: string | null }
export interface ActiveConnection { connection_ref: string; user_id: number; username: string; computer_id: number; computer_name: string; mode: string; joined?: boolean }
export interface ConnectionLog { id: number; computer_name?: string; status: string; connected_at?: string }
export interface AuditEvent { id: number; action: string; actor_username?: string; created_at?: string }

export type PageId = 'home' | 'workspace' | 'services' | 'remote' | 'users' | 'computers' | 'connections' | 'history' | 'logs' | 'settings' | 'about' | 'wizard'
