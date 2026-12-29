import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Monitor, Users, Radio, ScrollText, Settings, LogOut,
  Menu, X, Bell, ChevronDown, CircleHelp,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast, type ToastKind } from '@/context/ToastContext'
import { Avatar, Badge, Logo } from '@/components/ui'
import { APP_NAME } from '@/config'

const adminNav = [
  { to: '/app', label: 'Обзор', icon: LayoutDashboard, end: true },
  { to: '/app/computers', label: 'Компьютеры', icon: Monitor },
  { to: '/app/connections', label: 'Подключения', icon: Radio },
  { to: '/app/users', label: 'Пользователи', icon: Users },
  { to: '/app/logs', label: 'Журналы', icon: ScrollText },
  { to: '/app/settings', label: 'Настройки', icon: Settings },
]

const userNav = [
  { to: '/app', label: 'Рабочий стол', icon: LayoutDashboard, end: true },
  { to: '/app/history', label: 'История', icon: ScrollText },
  { to: '/app/settings', label: 'Настройки', icon: Settings },
]

type NoticeFilter = 'all' | 'error' | 'success'

const kindLabels: Record<ToastKind, string> = {
  info: 'Информация', success: 'Успешно', error: 'Ошибка', warning: 'Внимание',
}
const kindTones: Record<ToastKind, 'blue' | 'green' | 'red' | 'amber'> = {
  info: 'blue', success: 'green', error: 'red', warning: 'amber',
}
const noticeFilters: { value: NoticeFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'error', label: 'Ошибки' },
  { value: 'success', label: 'Успешные' },
]

export default function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { history: notifications, clearHistory } = useToast()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [bellOpen, setBellOpen] = useState(false)
  const [noticeFilter, setNoticeFilter] = useState<NoticeFilter>('all')

  const inDesktop = !!(window.desktopApi?.notify || window.desktopApi?.setFullscreen)
  const filteredNotifications = notifications.filter(n => {
    if (noticeFilter === 'error') return n.kind === 'error'
    if (noticeFilter === 'success') return n.kind === 'success'
    return true
  }).slice().reverse()

  const isAdmin = user?.role === 'admin'
  const nav = isAdmin ? adminNav : userNav

  const onLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className={`min-h-screen ${isAdmin ? 'role-admin-web' : 'role-user-web'} bg-[#f7f8fb]`}>
      {/* Sidebar: only in standalone web. Desktop App provides the single navigation. */}
      {!inDesktop && <aside className={`fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-ink-100 bg-white transition-transform duration-300 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 items-center justify-between border-b border-ink-100 px-5">
          <Logo />
          <div className="flex items-center gap-1.5">
            <span className={`hidden rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide sm:inline ${isAdmin ? 'bg-violet-100 text-violet-700' : 'bg-brand-50 text-brand-700'}`}>
              {isAdmin ? 'Admin' : 'User'}
            </span>
            <button className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 lg:hidden" onClick={() => setMobileOpen(false)}><X className="h-5 w-5" /></button>
          </div>
        </div>
        <nav className="scroll-thin flex-1 space-y-1 overflow-y-auto p-3">
          <p className="px-3 pb-2 pt-3 text-[10px] font-bold uppercase tracking-widest text-ink-400">Навигация</p>
          {nav.map(item => (
            <NavLink key={item.to} to={item.to} end={item.end} onClick={() => setMobileOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50 hover:text-ink-800'}`}>
              {({ isActive }) => <>
                <item.icon className={`h-[18px] w-[18px] ${isActive ? 'text-brand-600' : ''}`} />
                <span>{item.label}</span>
                {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-brand-500" />}
              </>}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-ink-100 p-3">
          <div className="rounded-xl bg-gradient-to-br from-brand-50 to-white p-3.5 ring-1 ring-brand-100">
            <CircleHelp className="h-5 w-5 text-brand-600" />
            <p className="mt-2 text-xs font-semibold text-ink-800">Нужна помощь?</p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-500">Инструкции по VNC/RDP и версиям Windows — в документации проекта.</p>
          </div>
        </div>
      </aside>}

      {!inDesktop && mobileOpen && <div className="fixed inset-0 z-30 bg-ink-900/40 lg:hidden" onClick={() => setMobileOpen(false)} />}

      {/* Main */}
      <div className={inDesktop ? '' : 'lg:pl-[248px]'}>
        <header className={`sticky top-0 z-20 flex items-center gap-3 px-4 backdrop-blur-md sm:px-6 ${inDesktop ? 'h-12 border-b-0 bg-transparent' : 'h-16 border-b border-ink-100 bg-white/90'}`}>
          {!inDesktop && <button className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 lg:hidden" onClick={() => setMobileOpen(true)}><Menu className="h-5 w-5" /></button>}
          {!inDesktop && <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink-900">{APP_NAME}</p>
            <p className="hidden text-[11px] text-ink-400 sm:block">Удалённый доступ к общему рабочему столу</p>
          </div>}
          {inDesktop && <div className="flex-1" />}

          {!inDesktop && isAdmin && <div className="relative">
            <button onClick={() => { setBellOpen(v => !v); setMenuOpen(false) }} className="relative rounded-xl p-2 text-ink-500 hover:bg-ink-100" aria-label="Уведомления">
              <Bell className="h-5 w-5" />
              {notifications.length > 0 && <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">{notifications.length}</span>}
            </button>
            {bellOpen && (
              <div className="absolute right-0 top-12 w-[min(90vw,380px)] animate-scale-in rounded-2xl border border-ink-100 bg-white p-3 shadow-pop">
                <div className="flex items-center justify-between px-1 pb-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-400">История уведомлений</p>
                  <button onClick={clearHistory} className="rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 hover:bg-ink-50 hover:text-ink-800">Очистить</button>
                </div>
                <div className="mb-2 flex gap-1 rounded-xl bg-ink-50 p-1">
                  {noticeFilters.map(f => (
                    <button key={f.value} onClick={() => setNoticeFilter(f.value)}
                      className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${noticeFilter === f.value ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}>
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="scroll-thin max-h-[420px] overflow-y-auto">
                  {filteredNotifications.length === 0 ? (
                    <p className="p-4 text-center text-sm text-ink-400">Уведомлений пока нет</p>
                  ) : filteredNotifications.map(n => (
                    <div key={n.id} className={`rounded-xl p-3 hover:bg-ink-50 ${n.kind === 'error' ? 'bg-rose-50/60' : n.kind === 'success' ? 'bg-emerald-50/50' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone={kindTones[n.kind]}>{kindLabels[n.kind]}</Badge>
                        <span className="shrink-0 text-[10px] text-ink-400">{n.time}</span>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-700">{n.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>}

          <div className="relative">
            <button onClick={() => { setMenuOpen(v => !v); setBellOpen(false) }} className="flex items-center gap-2.5 rounded-xl p-1 pr-2 hover:bg-ink-50">
              <Avatar name={user?.username || '?'} />
              <span className="hidden max-w-[120px] truncate text-sm font-semibold text-ink-800 sm:block">{user?.username}</span>
              <ChevronDown className="h-4 w-4 text-ink-400" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-12 w-56 animate-scale-in rounded-2xl border border-ink-100 bg-white p-2 shadow-pop">
                <div className="border-b border-ink-100 px-3 py-2.5">
                  <p className="truncate text-sm font-semibold text-ink-900">{user?.username}</p>
                  <div className="mt-1.5"><Badge tone={isAdmin ? 'violet' : 'blue'}>{isAdmin ? 'Администратор' : 'Пользователь'}</Badge></div>
                </div>
                <button onClick={onLogout} className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">
                  <LogOut className="h-4 w-4" /> Выйти
                </button>
              </div>
            )}
          </div>
        </header>

        <main className={`w-full ${inDesktop ? 'p-4 sm:p-6' : 'mx-auto max-w-[1440px] p-4 sm:p-6 lg:p-8'}`}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
