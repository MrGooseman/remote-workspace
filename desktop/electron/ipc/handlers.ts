import { BrowserWindow, app, dialog, ipcMain, session, shell } from 'electron'
import path from 'node:path'
import { checkDocker, checkEnv, checkHttp, checkPorts, checkProject, generateEnv, getLogs, getStatus, runOperation } from '../services/docker'
import { SettingsService, type DesktopSettings } from '../services/settings'
import { logger } from '../utils/logger'
import { notifier } from '../services/notifier'

export interface IpcResult<T = unknown> { ok: boolean; data?: T; error?: string }

const ALLOWED_CHANNELS: Set<string> = new Set([
  'app:getSettings', 'app:saveSettings', 'app:resetSettings', 'app:quit',
  'app:openExternal', 'app:openProjectFolder', 'app:openLogsFolder', 'app:chooseProject',
  'app:desktopLogs', 'app:clearLogView', 'app:notifyState', 'app:apiGet', 'app:notificationsRecord',
  'docker:check', 'docker:project', 'docker:env', 'docker:generateEnv',
  'docker:ports', 'docker:status', 'docker:start', 'docker:stop', 'docker:restart',
  'docker:logs', 'service:httpCheck',
  'window:openWorkspace', 'window:openRemoteDesktop', 'window:showMain',
] as const)

const ALLOWED_ROUTES = new Set([
  '/app', '/app/history', '/app/users', '/app/computers', '/app/connections', '/app/logs', '/app/settings', '/login',
])

function validRoute(route: string): boolean {
  return ALLOWED_ROUTES.has(route) || /^\/desktop\/\d+$/.test(route)
}

function isTrustedSender(event: Electron.IpcMainInvokeEvent): boolean {
  try {
    const url = event.senderFrame?.url || ''
    if (url.startsWith('file://')) return true
    if (url.startsWith('http://127.0.0.1:5174') || url.startsWith('http://localhost:5174')) return true
    return false
  } catch { return false }
}

function ok<T>(data: T): IpcResult<T> { return { ok: true, data } }
function fail(error: unknown): IpcResult<never> {
  const message = error instanceof Error ? error.message : String(error)
  logger.error('ipc', message)
  return { ok: false, error: message }
}

export interface IpcContext {
  settings: SettingsService
  getMainWindow: () => BrowserWindow | null
  openWorkspace: (route: string) => void
  quitApp: () => void
  onStateChange: (state: string) => void
}

export function registerIpc(ctx: IpcContext): void {
  ipcMain.handle('__probe__', () => true)

  const handle = (channel: string, fn: (args: any, event: Electron.IpcMainInvokeEvent) => unknown | Promise<unknown>) => {
    ipcMain.handle(channel, async (event, args) => {
      if (!ALLOWED_CHANNELS.has(channel) || !isTrustedSender(event)) {
        logger.warn('ipc', 'blocked IPC call: ' + channel)
        return fail('Недопустимый запрос')
      }
      try { return ok(await fn(args, event)) }
      catch (err) {
        // Expected 401 while the user has not signed in inside the embedded
        // window yet — this is not a system error and must not pollute logs.
        const message = err instanceof Error ? err.message : String(err)
        if (message.includes('Требуется вход')) return { ok: false, error: message }
        return fail(err)
      }
    })
  }

  handle('app:getSettings', () => ctx.settings.get())
  handle('app:saveSettings', (patch: Partial<DesktopSettings>) => {
    const next = ctx.settings.save(patch || {})
    notifier.setEnabled(next.notifications)
    ctx.getMainWindow()?.setTitle(`Remote Workspace · Панель управления · ${next.role === 'admin' ? 'Админ' : 'Пользователь'}`)
    return next
  })
  handle('app:resetSettings', () => {
    const next = ctx.settings.reset()
    notifier.setEnabled(next.notifications)
    return next
  })
  handle('app:quit', () => { ctx.quitApp(); return true })
  handle('app:openExternal', (url: string) => {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new Error('Разрешены только HTTPS-ссылки')
    void shell.openExternal(url)
    return true
  })
  handle('app:openProjectFolder', () => {
    const p = ctx.settings.get().projectPath
    if (!p || !path.isAbsolute(p)) throw new Error('Папка проекта не настроена')
    void shell.openPath(p)
    return true
  })
  handle('app:chooseProject', async () => {
    const win = ctx.getMainWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      title: 'Выберите папку проекта Remote Workspace',
    })
    if (result.canceled || !result.filePaths[0]) return null
    return result.filePaths[0]
  })
  handle('app:openLogsFolder', () => {
    const dir = path.join(app.getPath('userData'), 'logs')
    void shell.openPath(dir)
    return true
  })
  handle('app:desktopLogs', (args: { limit?: number } = {}) => logger.recent(args.limit || 300))
  handle('app:clearLogView', () => { logger.clearView(); return true })
  handle('app:notifyState', (state: string) => { ctx.onStateChange(state); return true })

  // Read-only proxy for a small, explicit set of backend GET endpoints.
  // Session cookies stay in the main process and are never returned to the renderer.
  const READ_ONLY_ENDPOINTS = new Set([
    '/api/computers/assigned', '/api/computers', '/api/connections/active', '/api/connections/active/mine',
    '/api/connections/history', '/api/auth/me', '/api/admin/logs',
  ])
  handle('app:apiGet', async (args: { path?: string } = {}) => {
    const endpoint = String(args.path || '')
    const endpointPath = endpoint.split('?')[0]
    if (!READ_ONLY_ENDPOINTS.has(endpointPath)) throw new Error('Недопустимый endpoint')
    const settings = ctx.settings.get()
    const base = settings.backendUrl.replace(/\/$/, '')
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error('Недопустимый адрес backend')
    const cookies = await session.defaultSession.cookies.get({ url: base })
    const cookie = cookies.map(c => `${c.name}=${c.value}`).join('; ')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    try {
      const res = await fetch(base + endpoint, {
        headers: cookie ? { Cookie: cookie } : {},
        signal: controller.signal,
      })
      const text = await res.text()
      if (res.status === 401 || res.status === 403) throw new Error('Требуется вход в веб-интерфейс')
      if (!res.ok) throw new Error(`Backend вернул ${res.status}`)
      return text ? JSON.parse(text) : null
    } finally { clearTimeout(timer) }
  })

  // Record shell-originated notifications. Webview notifications already call
  // /api/notifications themselves; Desktop renderer marks those as not-to-record.
  handle('app:notificationsRecord', async (args: { kind?: string; message?: string; computer_id?: number | null } = {}) => {
    const message = String(args.message || '').slice(0, 4000)
    if (!message) return true
    const kind = ['info', 'success', 'warning', 'error'].includes(args.kind || '') ? args.kind : 'info'
    const computer_id = Number.isInteger(args.computer_id) && (args.computer_id || 0) > 0 ? args.computer_id : null
    const settings = ctx.settings.get()
    const base = settings.backendUrl.replace(/\/$/, '')
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error('Недопустимый адрес backend')
    const cookies = await session.defaultSession.cookies.get({ url: base })
    const cookie = cookies.map(c => `${c.name}=${c.value}`).join('; ')
    const csrf = cookies.find(c => c.name === 'rw_csrf')?.value
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    try {
      const res = await fetch(base + '/api/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        },
        body: JSON.stringify({ kind, message, computer_id }),
        signal: controller.signal,
      })
      if (res.status === 401 || res.status === 403) throw new Error('Требуется вход в веб-интерфейс')
      if (!res.ok) throw new Error(`Backend вернул ${res.status}`)
      return true
    } finally { clearTimeout(timer) }
  })

  handle('docker:check', () => checkDocker(true))
  handle('docker:project', (args: { projectPath?: string } = {}) => checkProject(args.projectPath || ctx.settings.get().projectPath))
  handle('docker:env', (args: { projectPath?: string } = {}) => checkEnv(args.projectPath || ctx.settings.get().projectPath))
  handle('docker:generateEnv', (args: { projectPath?: string } = {}) => generateEnv(args.projectPath || ctx.settings.get().projectPath))
  handle('docker:ports', () => checkPorts([80, 8000, 4822, 8081, 8082]))
  handle('docker:status', () => getStatus(ctx.settings.get()))
  handle('docker:logs', (args: { service?: string; tail?: number } = {}) => getLogs(ctx.settings.get(), args.service || 'all', args.tail || 200))
  handle('service:httpCheck', (args: { url?: string } = {}) => checkHttp(args.url || ctx.settings.get().serviceUrl))

  const operation = (name: 'start' | 'stop' | 'restart') => handle('docker:' + name, async () => {
    const win = ctx.getMainWindow()
    const send = (text: string) => {
      logger.stream(text)
      win?.webContents.send('docker:output', text)
    }
    const result = await runOperation(ctx.settings.get(), name, send)
    if (!result.ok) notifier.show('Не удалось ' + (name === 'start' ? 'запустить' : name === 'stop' ? 'остановить' : 'перезапустить') + ' сервис', result.error || 'Неизвестная ошибка', 'error', 'docker-op-error')
    else notifier.show('Сервис ' + (name === 'start' ? 'запущен' : name === 'stop' ? 'остановлен' : 'перезапущен'), 'Remote Workspace', 'success', 'docker-op-ok')
    return result
  })
  operation('start')
  operation('stop')
  operation('restart')

  handle('window:openWorkspace', (args: { route?: string } = {}) => {
    const route = args.route || '/app'
    if (!validRoute(route)) throw new Error('Недопустимый адрес')
    ctx.openWorkspace(route)
    return true
  })
  handle('window:openRemoteDesktop', (args: { computerId?: number } = {}) => {
    const id = Number(args.computerId)
    if (!Number.isInteger(id) || id < 1) throw new Error('Неверный идентификатор компьютера')
    ctx.openWorkspace(`/desktop/${id}`)
    return true
  })
  handle('window:showMain', () => { ctx.getMainWindow()?.show(); ctx.getMainWindow()?.focus(); return true })
}
