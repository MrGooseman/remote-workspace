import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import WebAppPane from './components/WebAppPane'
import RemotePage from './pages/RemotePage'
import {
  Home, Monitor, Users, Server, Radio, ScrollText, Settings,
  Play, Square, RotateCw, ExternalLink, FolderOpen, Bell, X, CheckCircle2,
  AlertTriangle, ShieldCheck, RefreshCw,
} from 'lucide-react'
import { api, unwrap } from './services/ipc'
import { ToastProvider, useToast, type NoticeKind } from './context/ToastContext'
import type { DesktopSettings, PageId, ServiceStatus } from './types'
import HomePage from './pages/HomePage'
import ServicesPage from './pages/ServicesPage'
import LogsPage from './pages/LogsPage'
import SettingsPage from './pages/SettingsPage'
import WizardPage from './pages/WizardPage'
import AboutPage from './pages/AboutPage'

interface AppState {
  settings: DesktopSettings | null
  status: ServiceStatus | null
  page: PageId
  busy: string | null
  output: string[]
  go: (page: PageId) => void
  notify: (text: string, kind?: NoticeKind) => void
  runService: (operation: 'start' | 'stop' | 'restart') => Promise<void>
  refreshStatus: () => Promise<void>
  saveSettings: (patch: Partial<DesktopSettings>) => Promise<void>
  reportState: (state: string) => Promise<void>
  setBusy: (value: string | null) => void
  webRoute: string
  openWeb: (route: string, page?: PageId) => void
  chromeHidden: boolean
}

const Ctx = createContext<AppState | null>(null)
export const useApp = () => {
  const value = useContext(Ctx)
  if (!value) throw new Error('App context missing')
  return value
}

const PAGE_LABELS: Record<PageId, string> = {
  home: 'Главная',
  workspace: 'Веб-интерфейс',
  remote: 'Компьютеры',
  services: 'Службы',
  history: 'История',
  users: 'Пользователи',
  computers: 'Компьютеры (админ)',
  connections: 'Активные подключения',
  logs: 'Журналы',
  settings: 'Настройки',
  about: 'О приложении',
  wizard: 'Первый запуск',
}

const NAV: { id: PageId; label: string; icon: typeof Home; admin?: boolean }[] = [
  { id: 'home', label: 'Главная', icon: Home },
  { id: 'remote', label: 'Компьютеры', icon: Monitor },
  { id: 'workspace', label: 'Веб-интерфейс', icon: Server },
  { id: 'users', label: 'Пользователи', icon: Users, admin: true },
  { id: 'connections', label: 'Подключения', icon: Radio, admin: true },
  { id: 'logs', label: 'Журналы', icon: ScrollText, admin: true },
  { id: 'settings', label: 'Настройки', icon: Settings },
]

type NoticeFilter = 'all' | 'error' | 'success'
const noticeFilters: { value: NoticeFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'error', label: 'Ошибки' },
  { value: 'success', label: 'Успешные' },
]
const kindLabels: Record<NoticeKind, string> = {
  info: 'Информация', success: 'Успешно', error: 'Ошибка', warning: 'Внимание',
}

function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<DesktopSettings | null>(null)
  const [status, setStatus] = useState<ServiceStatus | null>(null)
  const [page, setPage] = useState<PageId>('home')
  const [busy, setBusy] = useState<string | null>(null)
  const [output, setOutput] = useState<string[]>([])
  const [webRoute, setWebRoute] = useState('/app')
  const [chromeHidden, setChromeHidden] = useState(false)
  const pushNotice = useToast().notify

  const notify = useCallback((text: string, kind: NoticeKind = 'info') => {
    pushNotice(text, kind)
  }, [pushNotice])

  const go = useCallback((next: PageId) => setPage(next), [])

  const routePage = useCallback((route: string): PageId => {
    if (route.includes('users')) return 'users'
    if (route.includes('computers')) return 'remote'
    if (route.includes('connections')) return 'connections'
    if (route.includes('history')) return 'history'
    if (route.startsWith('/desktop')) return 'workspace'
    return 'workspace'
  }, [])

  const openWeb = useCallback((route: string, page?: PageId) => {
    setWebRoute(route)
    setPage(page || routePage(route))
  }, [routePage])

  const load = useCallback(async () => {
    try {
      const s = unwrap(await api.getSettings())
      setSettings(s)
      if (s.theme) document.documentElement.dataset.theme = s.theme
      if (!s.wizardCompleted) setPage('wizard')
    } catch (err) { notify(String(err), 'error') }
    try { setStatus(unwrap(await api.dockerStatus())) }
    catch (err) { notify(String(err), 'error') }
  }, [notify])

  useEffect(() => { void load() }, [load])

  const refreshStatus = useCallback(async () => {
    try { setStatus(unwrap(await api.dockerStatus())) }
    catch (err) { notify(String(err), 'error') }
  }, [notify])

  const reportState = useCallback(async (state: string) => {
    try { await api.notifyState(state) } catch { /* noop */ }
  }, [])

  const saveSettings = useCallback(async (patch: Partial<DesktopSettings>) => {
    try {
      const next = unwrap(await api.saveSettings(patch))
      setSettings(next)
      if (next.theme) document.documentElement.dataset.theme = next.theme
      notify('Настройки сохранены', 'success')
    } catch (err) { notify(String(err), 'error'); throw err }
  }, [notify])

  const runService = useCallback(async (operation: 'start' | 'stop' | 'restart') => {
    setBusy(operation)
    setOutput([])
    const off = api.onDockerOutput(line => setOutput(prev => [...prev.slice(-400), ...line.split('\n').filter(Boolean)]))
    try {
      const res = await api[operation === 'start' ? 'dockerStart' : operation === 'stop' ? 'dockerStop' : 'dockerRestart']()
      if (!res.ok) notify(res.error || 'Операция не выполнена', 'error')
      else notify(operation === 'start' ? 'Сервис запущен' : operation === 'stop' ? 'Сервис остановлен' : 'Сервис перезапущен', 'success')
      await refreshStatus()
      await reportState(operation === 'stop' ? 'stopped' : 'running')
    } catch (err) { notify(String(err), 'error') }
    finally { off(); setBusy(null) }
  }, [notify, refreshStatus, reportState])

  useEffect(() => {
    const offState = api.onServiceState((s: any) => setStatus(s as ServiceStatus))
    const offCmd = api.onServiceCommand((cmd: string) => {
      if (cmd === 'start' || cmd === 'stop' || cmd === 'restart') void runService(cmd)
    })
    const offWeb = api.onNavigateWeb((route: string) => openWeb(route))
    const offFs = api.onHostFullscreen((value: boolean) => setChromeHidden(value))
    const offNav = api.onNavigate((route: string) => {
      if (route === '/about') go('about')
      else if (route === '/settings') go('settings')
      else if (route === '/remote') go('remote')
    })
    return () => { offState(); offCmd(); offWeb(); offFs(); offNav() }
  }, [runService, openWeb])

  const value = useMemo<AppState>(() => ({
    settings, status, page, busy, output, go, notify,
    runService, refreshStatus, saveSettings, reportState, setBusy,
    webRoute, openWeb, chromeHidden,
  }), [settings, status, page, busy, output, go, notify, runService, refreshStatus, saveSettings, reportState, webRoute, openWeb, chromeHidden])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

function Shell() {
  const { settings, status, page, go, openWeb, webRoute, chromeHidden, busy } = useApp()
  const isAdmin = settings?.role !== 'user'
  const roleLabel = isAdmin ? 'Администратор' : 'Пользователь'
  const { history: notices, clearHistory } = useToast()
  const [showNotices, setShowNotices] = useState(false)
  const [noticeFilter, setNoticeFilter] = useState<NoticeFilter>('all')

  const filteredNotices = notices.filter(n => {
    if (noticeFilter === 'error') return n.kind === 'error'
    if (noticeFilter === 'success') return n.kind === 'success'
    return true
  }).slice().reverse()

  const WEB_ROUTES: Partial<Record<PageId, string>> = {
    workspace: '/app',
    users: '/app/users',
    connections: '/app/connections',
    history: '/app/history',
  }
  const showPage = (id: PageId) => {
    if (id === 'remote' && isAdmin) {
      openWeb('/app/computers', 'remote')
      return
    }
    const route = WEB_ROUTES[id]
    if (route) openWeb(route, id)
    else go(id)
  }
  const state = status?.state || 'unknown'
  const stateLabel = ({ running: 'Запущен', stopped: 'Остановлен', starting: 'Запускается', error: 'Ошибка', unknown: 'Проверка…' } as Record<string, string>)[state] || state
  const dotClass = state === 'running' ? 'green' : state === 'error' ? 'red' : state === 'stopped' ? '' : 'amber'

  const serviceUrl = settings?.serviceUrl || 'http://127.0.0.1:80'
  const webPage = (route: string) => <WebAppPane route={route} serviceUrl={serviceUrl} />
  const pages: Record<PageId, ReactNode> = {
    workspace: webPage(webRoute),
    home: <HomePage />,
    services: <ServicesPage />,
    remote: isAdmin ? webPage(webRoute) : <RemotePage />,
    users: webPage(webRoute),
    computers: webPage(webRoute),
    connections: webPage(webRoute),
    history: webPage(webRoute),
    logs: isAdmin ? <LogsPage /> : <div className="card-body muted">Журналы доступны только администратору.</div>,
    settings: <SettingsPage />,
    about: <AboutPage />,
    wizard: <WizardPage />,
  }

  return (
    <div className={`app-shell role-${isAdmin ? 'admin' : 'user'} ${chromeHidden ? 'chrome-hidden' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Monitor size={19} /></div>
          <div>
            <div className="brand-title">{settings?.appName || 'Remote Workspace'}</div>
            <div className="brand-sub">Панель управления · Desktop</div>
            <span className={`role-chip ${isAdmin ? 'admin' : 'user'}`}>{isAdmin ? '● ADMIN' : '● USER'}</span>
          </div>
        </div>
        <div className="nav-group-title">{isAdmin ? 'Администрирование' : 'Рабочее пространство'}</div>
        {NAV.filter(item => !item.admin || isAdmin).map(item => (
          <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => showPage(item.id)}>
            <item.icon /> {item.label}
          </button>
        ))}
        <div className="sidebar-footer">
          {!settings?.wizardCompleted && <button className="nav-item" onClick={() => go('wizard')}><CheckCircle2 /> Первый запуск</button>}
          <div className="status-line"><span className={`dot ${dotClass}`} /> Сервис: {stateLabel}</div>
          <div className="status-line"><ShieldCheck size={13} /> Локальные данные защищены</div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <h1>{PAGE_LABELS[page] || 'Remote Workspace'}</h1>
            <div className="sub">Режим: <b>{roleLabel}</b> · управление сервисом без терминала и Docker CLI</div>
          </div>
          <div className="topbar-actions">
            {busy && <span className="badge amber"><RefreshCw size={12} className="spin" /> {busy}</span>}
            {isAdmin && <div style={{ position: 'relative' }}>
              <button className="btn small" onClick={() => setShowNotices(v => !v)} aria-label="Уведомления">
                <Bell /> Уведомления {notices.length > 0 && <span className="badge blue">{notices.length}</span>}
              </button>
              {showNotices && <div className="notice-history">
                <div className="row" style={{ padding: '10px 12px', borderBottom: '1px solid var(--border)' }}>
                  <b>История уведомлений</b><span className="spacer" />
                  <button className="btn small ghost" onClick={clearHistory}>Очистить</button>
                </div>
                <div className="row notice-filters" style={{ padding: '8px 10px', gap: 4 }}>
                  {noticeFilters.map(f => (
                    <button key={f.value} className={`btn small ${noticeFilter === f.value ? 'primary' : 'ghost'}`} onClick={() => setNoticeFilter(f.value)}>{f.label}</button>
                  ))}
                </div>
                <div className="notice-history-list scroll-thin">
                  {filteredNotices.length === 0 ? <div className="muted" style={{ padding: 14, fontSize: 12 }}>Уведомлений пока нет</div> : filteredNotices.map(n => (
                    <div key={n.id} className={`notice-history-item ${n.kind}`}>
                      <div className="row"><span className={`badge ${n.kind === 'error' ? 'red' : n.kind === 'success' ? 'green' : n.kind === 'warning' ? 'amber' : 'blue'}`}>{kindLabels[n.kind]}</span><span className="muted" style={{ fontSize: 11 }}>{n.time}</span></div>
                      <div style={{ marginTop: 6, fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' }}>{n.message}</div>
                    </div>
                  ))}
                </div>
              </div>}
            </div>}
            <button className="btn small" onClick={() => void api.openProjectFolder()}><FolderOpen /> Папка проекта</button>
            <button className="btn small" onClick={() => void api.openExternal('https://www.docker.com/products/docker-desktop/')}><ExternalLink /> Docker</button>
          </div>
        </header>
        <main className="content"><div className="content-inner">{pages[page]}</div></main>
      </div>

    </div>
  )
}

export default function App() {
  return <ToastProvider><AppProvider><Shell /></AppProvider></ToastProvider>
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="section-title">{children}</div>
}

export function ErrorNotice({ text }: { text?: string }) {
  if (!text) return null
  return <div className="notice error"><AlertTriangle size={14} /> {text}</div>
}

export function Modal({ title, message, confirmLabel = 'Подтвердить', danger, onConfirm, onClose }: {
  title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void
}) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-head">{title}</div>
        <div className="modal-body">{message}</div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Отмена</button>
          <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

export { Play, Square, RotateCw, X, Bell }
