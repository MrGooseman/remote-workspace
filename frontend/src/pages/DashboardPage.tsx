import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Monitor, Radio, Clock3, Play, Square, RefreshCw, Server, Activity,
  Users, ArrowUpRight, History, ShieldCheck, Wifi, WifiOff, Info,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { Badge, Button, EmptyState, LoadingState, StatusDot } from '@/components/ui'
import { adminApi, computersApi, connectionsApi } from '@/services/endpoints'
import QuickConnect from '@/components/QuickConnect'
import type { ActiveConnection, Computer, ConnectionLogEntry } from '@/types'
import ChatPanel from '@/components/ChatPanel'
import { errorMessage, formatDate, formatDuration, statusLabel } from '@/utils/format'

export default function DashboardPage() {
  const { user } = useAuth()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [computers, setComputers] = useState<Computer[]>([])
  const [active, setActive] = useState<ActiveConnection[]>([])
  const [history, setHistory] = useState<ConnectionLogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [system, setSystem] = useState<{ users: number; admins: number } | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [c, a, h] = await Promise.all([
        computersApi.assigned(),
        connectionsApi.activeMine(),
        connectionsApi.history({ limit: 6 }),
      ])
      setComputers(c)
      setActive(a)
      setHistory(h.items)
      if (user?.role === 'admin') {
        try { setSystem(await adminApi.system()) } catch { /* ignore */ }
      }
    } catch (err) {
      notify(errorMessage(err), 'error')
    } finally {
      setLoading(false)
    }
  }, [notify, user?.role])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void load(true) }, 3000)
    return () => clearInterval(id)
  }, [load])

  // На ПК владельца (в браузере которого открыт этот сайт) при активном
  // теневом подключении обычное меню заменяется чатом компьютера(-ов).
  // Работает для любого ПК с режимом тени, а не для конкретного.
  const shadowComputers = computers.filter(c => c.shadow_mode && c.shadow_active)
  const [shadowChatId, setShadowChatId] = useState<number | null>(null)
  const shadowComputer = shadowComputers.find(c => c.id === shadowChatId) || shadowComputers[0]

  const checkStatus = async (computer: Computer) => {
    setChecking(true)
    try {
      const s = await computersApi.status(computer.id)
      setComputers(prev => prev.map(c => c.id === computer.id ? { ...c, status: s.status as Computer['status'] } : c))
      notify(s.reachable ? 'Компьютер в сети и готов к подключению' : 'Компьютер недоступен: проверьте VNC/RDP-сервер и сеть', s.reachable ? 'success' : 'warning', computer.id)
    } catch (err) { notify(errorMessage(err), 'error', computer.id) }
    finally { setChecking(false) }
  }

  const connect = (computer: Computer, mode: 'control' | 'view') => {
    navigate(`/desktop/${computer.id}${mode === 'view' ? '?mode=view' : ''}`)
  }

  const disconnect = async (connection: ActiveConnection) => {
    try {
      await connectionsApi.disconnect(connection.connection_ref)
      notify('Подключение завершено', 'success', connection.computer_id)
      await load(true)
    } catch (err) { notify(errorMessage(err), 'error', connection.computer_id) }
  }

  if (loading) return <LoadingState text="Загружаем рабочее пространство…" />

  if (shadowComputer) {
    return (
      <div className="fixed inset-0 z-20 flex flex-col bg-[#0f1320] text-white">
        <div className="flex items-center gap-3 border-b border-white/10 bg-[#171c28] px-5 py-3">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">Режим тени · {shadowComputer.name}</p>
            <p className="text-[11px] text-white/50">Подключён удалённый пользователь. Здесь чат и обмен файлами этого ПК.</p>
          </div>
          <Badge tone="green">Активно</Badge>
        </div>
        {shadowComputers.length > 1 && (
          <div className="flex gap-2 overflow-x-auto border-b border-white/10 bg-[#171c28] px-5 py-2">
            {shadowComputers.map(c => (
              <button key={c.id} type="button" onClick={() => setShadowChatId(c.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${c.id === shadowComputer.id ? 'bg-brand-600 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10'}`}>
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex min-h-0 flex-1 items-center justify-center p-3 sm:p-6">
          <div className="flex h-full w-full max-w-2xl flex-col">
            <ChatPanel key={shadowComputer.id} computerId={shadowComputer.id} computerName={shadowComputer.name} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Личный кабинет</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink-900 sm:text-3xl">
            Здравствуйте, {user?.username}
          </h1>
          <p className="mt-1.5 text-sm text-ink-500">Рабочий стол Windows доступен для подключения.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void load(true)}><RefreshCw className="h-4 w-4" /> Обновить</Button>
        </div>
      </div>

      <QuickConnect computers={computers} isAdmin={user?.role === 'admin'} />

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { icon: Monitor, label: 'Компьютеров', value: String(computers.length), tone: 'text-brand-600 bg-brand-50' },
          { icon: Radio, label: 'Активных подключений', value: String(active.length), tone: 'text-emerald-600 bg-emerald-50' },
          { icon: Clock3, label: 'Сессий в истории', value: String(history.length), tone: 'text-violet-600 bg-violet-50' },
          { icon: Users, label: 'Пользователей', value: system ? String(system.users) : '—', tone: 'text-amber-600 bg-amber-50', adminOnly: true },
        ].filter(s => !s.adminOnly || user?.role === 'admin').map((s, i) => (
          <div key={i} className="card p-4">
            <div className="flex items-center justify-between">
              <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${s.tone}`}><s.icon className="h-5 w-5" /></div>
              <Activity className="h-4 w-4 text-ink-200" />
            </div>
            <p className="mt-4 text-2xl font-extrabold tracking-tight text-ink-900">{s.value}</p>
            <p className="mt-0.5 text-xs font-medium text-ink-500">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)]">
        {/* All available per-PC connections */}
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <div><h2 className="text-sm font-bold text-ink-900">Компьютеры</h2><p className="mt-0.5 text-xs text-ink-400">Общий рабочий стол · VNC / RDP через браузер</p></div>
            <Badge tone={computers.some(c => c.status === 'online') ? 'green' : 'amber'}>{computers.length}</Badge>
          </div>

          {computers.length === 0 ? <EmptyState icon={<Monitor className="h-6 w-6" />} title="Компьютеры не настроены" description="Администратор должен добавить компьютеры и назначить их вашему пользователю." /> : (
            <div className="grid gap-4 p-4 md:grid-cols-2">
              {computers.map(computer => {
                const myActive = active.find(a => a.computer_id === computer.id)
                return (
                  <article key={computer.id} className="rounded-xl border border-ink-100 p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-soft"><Monitor className="h-5 w-5" /></div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-bold text-ink-900">{computer.name}</h3><Badge tone={computer.status === 'online' ? 'green' : computer.status === 'offline' ? 'neutral' : 'amber'}><StatusDot status={computer.status} /> {statusLabel[computer.status || 'unknown']}</Badge></div>
                        <p className="mt-1 text-xs leading-relaxed text-ink-500">{computer.description || 'Один общий рабочий стол Windows'}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-ink-500">
                      <span className="flex items-center gap-1.5"><Server className="h-3 w-3" /> {computer.host}:{computer.port}</span>
                      <span className="flex items-center gap-1.5"><Radio className="h-3 w-3" /> {computer.protocol.toUpperCase()}</span>
                      <span className="flex items-center gap-1.5"><ShieldCheck className="h-3 w-3" /> {computer.allow_control ? 'Управление' : 'Просмотр'}</span>
                      {computer.shadow_mode && <span className="flex items-center gap-1.5 font-semibold text-emerald-600">Режим тени</span>}
                      {computer.public_id && <span className="font-mono">ID {computer.public_id}</span>}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => connect(computer, 'control')} disabled={!!myActive}><Play className="h-3.5 w-3.5" /> Подключиться</Button>
                      {computer.allow_control && <Button variant="secondary" size="sm" onClick={() => connect(computer, 'view')} disabled={!!myActive}><Monitor className="h-3.5 w-3.5" /> Только просмотр</Button>}
                      {myActive && <Button variant="secondary" size="sm" onClick={() => void disconnect(myActive)}><Square className="h-3.5 w-3.5" /> Отключиться</Button>}
                      <Button variant="ghost" size="sm" onClick={() => void checkStatus(computer)} disabled={checking} loading={checking}>
                        {checking ? null : computer.status === 'online' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                        Проверить
                      </Button>
                    </div>

                    {myActive && (
                      <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/70 p-2.5 text-xs">
                        <span className="relative flex h-2 w-2"><span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative h-2 w-2 rounded-full bg-emerald-500" /></span>
                        <span className="flex-1 text-emerald-900">Подключено · {myActive.mode === 'control' ? 'управление' : 'просмотр'}</span>
                        <Button size="sm" variant="secondary" onClick={() => navigate(`/desktop/${computer.id}`)}>Открыть <ArrowUpRight className="h-3 w-3" /></Button>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Side */}
        <div className="space-y-6">
          <section className="card overflow-hidden">
            <div className="border-b border-ink-100 px-5 py-4">
              <h2 className="text-sm font-bold text-ink-900">Состояние сервиса</h2>
            </div>
            <div className="space-y-3.5 p-5 text-sm">
              {[
                { ok: true, label: 'Сервер авторизации' },
                { ok: computers.some(c => c.status === 'online'), label: 'Удалённые ПК (VNC/RDP)' },
                { ok: true, label: 'Guacamole / guacd' },
              ].map(r => <div key={r.label} className="flex items-center justify-between">
                <span className="text-ink-600">{r.label}</span>
                <span className={`flex items-center gap-1.5 text-xs font-semibold ${r.ok ? 'text-emerald-600' : 'text-ink-400'}`}>
                  <StatusDot status={r.ok ? 'online' : 'unknown'} /> {r.ok ? 'OK' : 'проверить'}
                </span>
              </div>)}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
              <h2 className="text-sm font-bold text-ink-900">Последние подключения</h2>
              <History className="h-4 w-4 text-ink-400" />
            </div>
            {history.length === 0 ? <div className="p-5"><EmptyState icon={<Clock3 className="h-5 w-5" />} title="История пуста" description="Здесь появятся ваши подключения." /></div> : (
              <div className="divide-y divide-ink-100">
                {history.slice(0, 5).map(h => <div key={h.id} className="flex items-center gap-3 px-5 py-3">
                  <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${h.status === 'active' || h.status === 'connecting' ? 'bg-emerald-50 text-emerald-600' : 'bg-ink-100 text-ink-500'}`}>
                    <Monitor className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink-800">{h.computer_name || 'Компьютер'}</p>
                    <p className="text-[11px] text-ink-400">{formatDate(h.connected_at)} · {formatDuration(h.duration_seconds)}</p>
                  </div>
                  <Badge tone={h.status === 'active' ? 'green' : h.status === 'error' ? 'red' : 'neutral'}>{statusLabel[h.status] || h.status}</Badge>
                </div>)}
              </div>
            )}
          </section>

          <div className="flex gap-3 rounded-2xl border border-brand-100 bg-brand-50/70 p-4">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <p className="text-xs leading-relaxed text-brand-900/80">Все пользователи видят <strong>один и тот же экран</strong>. При одновременном управлении мышь и клавиатура могут конфликтовать — используйте режим просмотра, если вы не хотите управлять.</p>
          </div>
        </div>
      </div>
    </div>
  )
}
