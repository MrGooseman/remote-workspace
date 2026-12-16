import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { logger } from '../utils/logger'

export interface DesktopSettings {
  appName: string
  theme: 'light' | 'dark'
  language: 'ru' | 'en'
  /** Display preference only — real permissions are enforced by the backend. */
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

export const DEFAULT_SETTINGS: DesktopSettings = {
  appName: 'Remote Workspace',
  theme: 'light',
  language: 'ru',
  role: 'admin',
  launchAtLogin: false,
  minimizeToTray: true,
  closeBehavior: 'tray',
  notifications: true,
  projectPath: '',
  composePath: 'docker-compose.yml',
  serviceUrl: 'http://127.0.0.1:80',
  backendUrl: 'http://127.0.0.1:8000',
  frontendUrl: 'http://127.0.0.1:80',
  remoteHost: '',
  remotePort: 5900,
  windowSize: '1280x800',
  fullscreenOnConnect: false,
  defaultScale: 1,
  autoReconnect: true,
  httpsEnabled: false,
  wizardCompleted: false,
  lastServiceState: 'unknown',
}

const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof DesktopSettings)[]

export class SettingsService {
  private file: string

  constructor() {
    this.file = path.join(app.getPath('userData'), 'settings.json')
  }

  get(): DesktopSettings {
    try {
      if (!fs.existsSync(this.file)) return { ...DEFAULT_SETTINGS, projectPath: this.defaultProjectPath() }
      const raw = fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '')
      const parsed = JSON.parse(raw) as Partial<DesktopSettings>
      const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>
      for (const key of SETTINGS_KEYS) {
        if (parsed[key] !== undefined) out[key] = parsed[key]
      }
      if (!out.projectPath) out.projectPath = this.defaultProjectPath()
      return out as unknown as DesktopSettings
    } catch (err) {
      logger.warn('settings', 'failed to read settings, using defaults: ' + String(err))
      return { ...DEFAULT_SETTINGS, projectPath: this.defaultProjectPath() }
    }
  }

  save(patch: Partial<DesktopSettings>): DesktopSettings {
    const current = this.get()
    const next = { ...current }
    for (const key of SETTINGS_KEYS) {
      if (patch[key] !== undefined) (next as Record<string, unknown>)[key] = patch[key]
    }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8')
    } catch (err) {
      logger.error('settings', 'failed to save settings: ' + String(err))
      throw new Error('Не удалось сохранить настройки')
    }
    if (next.launchAtLogin !== current.launchAtLogin) {
      try { app.setLoginItemSettings({ openAtLogin: next.launchAtLogin }) }
      catch (err) { logger.warn('settings', 'autostart update failed: ' + String(err)) }
    }
    return next
  }

  reset(): DesktopSettings {
    const next: DesktopSettings = { ...DEFAULT_SETTINGS, projectPath: this.defaultProjectPath() }
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8')
    try { app.setLoginItemSettings({ openAtLogin: false }) } catch { /* noop */ }
    return next
  }

  /**
   * In the installed app the compose project is copied from the read-only
   * bundle into a writable userData folder on first launch, so the wizard can
   * create .env without administrator rights. Updates never overwrite it.
   */
  defaultProjectPath(): string {
    if (app.isPackaged) {
      const bundled = path.join(path.dirname(app.getAppPath()), 'project')
      const writable = path.join(app.getPath('userData'), 'project')
      const composeInWritable = path.join(writable, 'docker-compose.yml')
      if (!fs.existsSync(composeInWritable) && fs.existsSync(path.join(bundled, 'docker-compose.yml'))) {
        try {
          fs.mkdirSync(writable, { recursive: true })
          fs.cpSync(bundled, writable, { recursive: true, force: false })
        } catch (err) {
          logger.warn('settings', 'failed to prepare writable project: ' + String(err))
        }
      }
      if (fs.existsSync(composeInWritable)) return writable
      return bundled
    }
    return path.resolve(__dirname, '..', '..')
  }
}
