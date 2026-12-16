import { BrowserWindow, Menu, app, dialog, ipcMain, nativeImage, session, shell } from 'electron'
import path from 'node:path'
import { registerIpc } from './ipc/handlers'
import { SettingsService } from './services/settings'
import { getStatus } from './services/docker'
import { TrayService } from './services/tray'
import { notifier } from './services/notifier'
import { initLogger, logger } from './utils/logger'

// Node's default warning printer writes to stderr. When the app is launched
// from a short-lived console (or a detached process), that pipe can be closed,
// and console.error then throws EPIPE inside the main process. Route warnings
// to our own file logger instead.
initLogger()
process.removeAllListeners('warning')
process.on('warning', (warning: Error) => {
  logger.warn('process', `${warning.name}: ${warning.message}`)
})

// The service is also reached over the Radmin VPN address (plain HTTP, not a
// secure context), where Chromium hides the async Clipboard API entirely.
// Treat that origin as secure inside the Desktop App so the remote-desktop
// clipboard sync works there too. Regular browsers still need 127.0.0.1.
app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', 'http://26.8.80.0')

const settingsService = new SettingsService()
let mainWindow: BrowserWindow | null = null
let isQuitting = false
let serviceState = 'unknown'
// A single reusable window for the whole web UI — opening different sections
// must not spawn a new window every time.
let webWindow: BrowserWindow | null = null

ipcMain.on('app:getPreloadPath', (event) => {
  event.returnValue = path.join(__dirname, 'webview-preload.js')
})

ipcMain.handle('window:setSize', (_event, args: { width?: number; height?: number } = {}) => {
  const width = Number(args.width)
  const height = Number(args.height)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 640 || width > 3840 || height < 480 || height > 2160) {
    return { ok: false, error: 'Недопустимый размер окна' }
  }
  const win = mainWindow
  if (!win) return { ok: false, error: 'Окно не найдено' }
  if (win.isFullScreen()) win.setFullScreen(false)
  win.setSize(width, height)
  win.center()
  return { ok: true, width, height }
})

ipcMain.handle('host:notify', (_event, payload: { kind?: string; message?: string }) => {
  mainWindow?.webContents.send('host:notification', {
    kind: payload?.kind || 'info',
    message: String(payload?.message || ''),
  })
  return true
})

ipcMain.handle('window:setFullscreen', (event, value: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!win) return false
  const enabled = !!value
  win.setFullScreen(enabled)
  mainWindow?.webContents.send('host:fullscreen', enabled)
  return win.isFullScreen()
})

const iconPath = path.join(__dirname, '..', 'build', 'icon.ico')
const appIcon = nativeImage.createFromPath(iconPath)

function workspaceTitle(route: string): string {
  const role = settingsService.get().role === 'admin' ? 'Админ' : 'Пользователь'
  const section = route.startsWith('/desktop') ? 'Удалённый рабочий стол'
    : route.includes('users') ? 'Пользователи'
      : route.includes('computers') ? 'Компьютеры'
        : route.includes('connections') ? 'Подключения'
          : route.includes('logs') ? 'Журналы'
            : route.includes('history') ? 'История'
              : route.includes('settings') ? 'Настройки'
                : route.includes('login') ? 'Вход' : 'Главная'
  return `Remote Workspace · ${section} · ${role}`
}

function openWorkspace(route: string): void {
  const base = settingsService.get().serviceUrl.replace(/\/$/, '')
  const target = base + route

  // Reuse the existing window and just navigate it.
  if (webWindow && !webWindow.isDestroyed()) {
    if (!webWindow.isVisible()) webWindow.show()
    webWindow.focus()
    webWindow.setTitle(workspaceTitle(route))
    if (!webWindow.webContents.getURL().startsWith(target)) void webWindow.loadURL(target)
    return
  }

  webWindow = new BrowserWindow({
    title: workspaceTitle(route),
    icon: appIcon,
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 480,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })
  const win = webWindow
  void win.loadURL(target)

  // Never open arbitrary URLs inside Electron.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(base)) return { action: 'allow' }
    if (/^https:\/\//i.test(url)) { void shell.openExternal(url); return { action: 'deny' } }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(base)) {
      event.preventDefault()
      if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    }
  })
  win.webContents.on('did-navigate', () => {
    try { win.setTitle(workspaceTitle(new URL(win.webContents.getURL()).pathname)) }
    catch { /* ignore invalid url */ }
  })
  win.on('closed', () => { webWindow = null })
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    title: `Remote Workspace · Панель управления · ${settingsService.get().role === 'admin' ? 'Админ' : 'Пользователь'}`,
    icon: appIcon,
    width: 1180,
    height: 780,
    minWidth: 880,
    minHeight: 600,
    show: false,
    backgroundColor: '#f7f8fb',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // The existing web UI is embedded in the main window as a <webview>.
      webviewTag: true,
    },
  })

  const dev = process.env.RW_DEV === '1'
  if (dev) void mainWindow.loadURL('http://127.0.0.1:5174')
  else void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })

  mainWindow.on('close', (event) => {
    if (isQuitting) return
    const settings = settingsService.get()
    const shouldTray = settings.closeBehavior === 'tray' || (settings.closeBehavior === 'ask' && serviceState === 'running')
    if (shouldTray && settings.minimizeToTray) {
      event.preventDefault()
      mainWindow?.hide()
      notifier.show('Приложение свёрнуто в трей', 'Remote Workspace продолжает работать', 'info', 'minimized')
    } else if (settings.closeBehavior === 'ask') {
      event.preventDefault()
      const answer = dialog.showMessageBoxSync({
        type: 'question',
        buttons: ['Свернуть в трей', 'Выйти', 'Отмена'],
        defaultId: 0,
        title: 'Remote Workspace',
        message: serviceState === 'running'
          ? 'Сервис Remote Workspace запущен. Что сделать?'
          : 'Закрыть приложение?',
        detail: 'При выходе Docker-контейнеры и данные не удаляются.',
      })
      if (answer === 0) { mainWindow?.hide(); return }
      if (answer === 1) { isQuitting = true; app.quit(); return }
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) { void shell.openExternal(url); return { action: 'deny' } }
    return { action: 'deny' }
  })
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Приложение',
      submenu: [
        { label: 'О приложении', click: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate', '/about') } },
        { type: 'separator' },
        { label: 'Настройки', accelerator: 'Ctrl+,', click: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate', '/settings') } },
        { type: 'separator' },
        { role: 'quit', label: 'Выход' },
      ],
    },
    {
      label: 'Сервис',
      submenu: [
        { label: 'Dashboard', click: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate-web', '/app') } },
        { label: 'Удалённый рабочий стол', click: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate-web', '/desktop/1') } },
        { type: 'separator' },
        { label: 'Обновить статус', click: () => { void refreshState() } },
      ],
    },
    {
      label: 'Вид',
      submenu: [
        { role: 'reload', label: 'Перезагрузить' },
        { role: 'toggleDevTools', label: 'Инструменты разработчика' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Сбросить масштаб' },
        { role: 'zoomIn', label: 'Увеличить' },
        { role: 'zoomOut', label: 'Уменьшить' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Полный экран' },
      ],
    },
    { role: 'help', label: 'Справка', submenu: [{ label: 'Документация', click: () => void shell.openExternal('https://github.com/') }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function refreshState(): Promise<void> {
  const status = await getStatus(settingsService.get())
  serviceState = status.state
  tray?.setState(status.state)
  mainWindow?.webContents.send('service:state', status)
  if (settingsService.get().lastServiceState !== status.state) {
    settingsService.save({ lastServiceState: status.state })
  }
}

let tray: TrayService | null = null

function quitApp(): void {
  isQuitting = true
  if (serviceState === 'running') {
    const answer = dialog.showMessageBoxSync({
      type: 'warning',
      buttons: ['Выйти, оставив сервис запущенным', 'Отмена'],
      defaultId: 0,
      title: 'Remote Workspace',
      message: 'Сервис Remote Workspace сейчас запущен.',
      detail: 'При выходе приложения Docker-контейнеры и volumes не удаляются. Сервис останется запущенным.',
    })
    if (answer === 1) { isQuitting = false; return }
  }
  app.quit()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) { mainWindow.show(); mainWindow.focus() }
  })

  app.whenReady().then(() => {
    initLogger()
    logger.info('main', 'Remote Workspace Desktop starting')
    // The embedded web UI needs clipboard access for the remote-desktop
    // clipboard sync (local <-> remote). The app only loads our own local
    // service pages, so granting clipboard permissions to this session is safe.
    const allowedPermissions = new Set(['clipboard-read', 'clipboard-write', 'notifications'])
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(allowedPermissions.has(permission))
    })
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => allowedPermissions.has(permission))
    const settings = settingsService.get()
    notifier.setEnabled(settings.notifications)

    createMainWindow()
    buildMenu()

    tray = new TrayService({
      show: () => { mainWindow?.show(); mainWindow?.focus() },
      openDashboard: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate-web', '/app') },
      connect: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate-web', '/desktop/1') },
      settings: () => { mainWindow?.show(); mainWindow?.webContents.send('navigate', '/settings') },
      start: () => { mainWindow?.show(); mainWindow?.webContents.send('service:command', 'start') },
      stop: () => { mainWindow?.show(); mainWindow?.webContents.send('service:command', 'stop') },
      restart: () => { mainWindow?.show(); mainWindow?.webContents.send('service:command', 'restart') },
      quit: quitApp,
      getState: () => serviceState,
    })
    tray.create()

    registerIpc({
      settings: settingsService,
      getMainWindow: () => mainWindow,
      openWorkspace,
      quitApp,
      onStateChange: (state) => { serviceState = state; tray?.setState(state) },
    })

    void refreshState()
    setInterval(() => { void refreshState() }, 15000)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
      else mainWindow?.show()
    })
  })

  app.on('window-all-closed', () => {
    if (isQuitting) app.quit()
    // otherwise stay alive in the tray
  })

  app.on('before-quit', () => {
    isQuitting = true
    logger.info('main', 'application exiting (docker containers are left untouched)')
  })
}
