import { Menu, Tray, app, nativeImage } from 'electron'
import path from 'node:path'
import { logger } from '../utils/logger'

export interface TrayActions {
  show: () => void
  openDashboard: () => void
  connect: () => void
  settings: () => void
  start: () => void
  stop: () => void
  restart: () => void
  quit: () => void
  getState: () => string
}

export class TrayService {
  private tray: Tray | null = null
  private state = 'unknown'

  constructor(private actions: TrayActions) {}

  create(): void {
    const iconPath = path.join(__dirname, '..', '..', 'build', 'icon.ico')
    const image = nativeImage.createFromPath(iconPath)
    const fallback = nativeImage.createEmpty()
    this.tray = new Tray(image.isEmpty() ? fallback : image)
    this.tray.setToolTip('Remote Workspace')
    this.tray.on('double-click', () => this.actions.show())
    this.rebuild()
    logger.info('tray', 'system tray created')
  }

  setState(state: string): void {
    if (this.state === state) return
    this.state = state
    this.rebuild()
  }

  private rebuild(): void {
    if (!this.tray) return
    const running = this.state === 'running'
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Remote Workspace', enabled: false },
      { type: 'separator' },
      { label: `Статус сервиса: ${this.statusLabel()}`, enabled: false },
      { type: 'separator' },
      { label: 'Открыть приложение', click: () => this.actions.show() },
      { label: 'Dashboard', click: () => this.actions.openDashboard() },
      { label: 'Подключиться к удалённому ПК', click: () => this.actions.connect() },
      { type: 'separator' },
      { label: 'Запустить сервис', enabled: !running, click: () => this.actions.start() },
      { label: 'Остановить сервис', enabled: running, click: () => this.actions.stop() },
      { label: 'Перезапустить сервис', enabled: running, click: () => this.actions.restart() },
      { type: 'separator' },
      { label: 'Настройки', click: () => this.actions.settings() },
      { label: 'О приложении', click: () => this.actions.show() },
      { type: 'separator' },
      { label: 'Выход', click: () => this.actions.quit() },
    ]))
  }

  private statusLabel(): string {
    return ({ running: 'Запущен', stopped: 'Остановлен', starting: 'Запускается', error: 'Ошибка', unknown: 'Неизвестно' } as Record<string, string>)[this.state] || 'Неизвестно'
  }

  destroy(): void { this.tray?.destroy(); this.tray = null }
}

export function appIcon(): ReturnType<typeof nativeImage.createFromPath> {
  const p = path.join(app.getAppPath(), 'build', 'icon.ico')
  return nativeImage.createFromPath(p)
}
