import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Monitor, Users, Radio, ScrollText, ArrowRight, Server, Clock3, RefreshCw } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import { Badge, Button, LoadingState, StatusDot } from '@/components/ui'
import { adminApi, computersApi, connectionsApi } from '@/services/endpoints'
import QuickConnect from '@/components/QuickConnect'
import { errorMessage, formatDuration, formatTime, statusLabel } from '@/utils/format'
import { useToast } from '@/context/ToastContext'
import type { ActiveConnection, AuditEntry, Computer } from '@/types'

export default function OverviewPage() {
  const { notify } = useToast()
  const [loading, setLoading] = useState(true)
  const [system, setSystem] = useState<{ users: number; admins: number } | null>(null)
  const [computers, setComputers] = useState<Computer[]>([])
  const [active, setActive] = useState<ActiveConnection[]>([])
  const [logs, setLogs] = useState<AuditEntry[]>([])
  const [logsTotal, setLogsTotal] = useState(0)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [s, c, a, l] = await Promise.all([
        adminApi.system(), computersApi.list(), connectionsApi.active(), adminApi.logs({ limit: 6 }),
      ])
      setSystem(s); setComputers(c); setActive(a.items); setLogs(l.items); setLogsTotal(l.total)
    } catch (err) { if (!silent) notify(errorMessage(err), 'error') }
    finally { if (!silent) setLoading(false) }
  }, [notify])

  useEffect(() => {
    void load()
    const id = setInterval(() => { if (!document.hidden) void load(true) }, 10000)
    return () => clearInterval(id)
  }, [load])

  if (loading) return <LoadingState text="Загружаем сводку…" />

  const cards = [
    { icon: Monitor, label: 'Компьютеры', value: String(computers.length), to: '/app/computers', tone: 'bg-brand-50 text-brand-600' },
    { icon: Users, label: 'Пользователи', value: String(system?.users ?? 0), to: '/app/users', tone: 'bg-violet-50 text-violet-600' },
    { icon: Radio, label: 'Активные подключения', value: String(active.length), to: '/app/connections', tone: 'bg-emerald-50 text-emerald-600' },
    { icon: ScrollText, label: 'Записей в журнале', value: String(logsTotal), to: '/app/logs', tone: 'bg-amber-50 text-amber-600' },
  ]

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Административная панель" title="Обзор системы"
        description="Состояние сервиса, активные подключения и последние события."
        actions={<Button variant="secondary" onClick={() => void load(true)}><RefreshCw className="h-4 w-4" /> Обновить</Button>} />

      <QuickConnect computers={computers} isAdmin />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c, i) => <Link key={i} to={c.to} className="card group p-5 transition hover:-translate-y-0.5 hover:shadow-pop">
          <div className="flex items-center justify-between">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${c.tone}`}><c.icon className="h-5 w-5" /></div>
            <ArrowRight className="h-4 w-4 text-ink-300 transition group-hover:translate-x-1 group-hover:text-brand-500" />
          </div>
          <p className="mt-4 text-2xl font-extrabold tracking-tight text-ink-900">{c.value}</p>
          <p className="mt-0.5 text-xs font-medium text-ink-500">{c.label}</p>
        </Link>)}
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-ink-900">Компьютеры</h2>
            <p className="mt-0.5 text-xs text-ink-400">Администратор может подключаться к любому настроенному ПК</p>
          </div>
          <Link to="/app/computers" className="text-xs font-semibold text-brand-600 hover:underline">Настроить →</Link>
        </div>
        {computers.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-ink-400">Компьютеры не добавлены. Добавьте их в разделе «Компьютеры».</div>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {computers.map(c => (
                <div key={c.id} className="rounded-xl border border-ink-100 p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><Monitor className="h-4 w-4" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink-900">{c.name}</p>
                      <p className="truncate font-mono text-[11px] text-ink-400">{c.host}:{c.port} · {c.protocol.toUpperCase()}</p>
                    </div>
                    <Badge tone={c.status === 'online' ? 'green' : c.status === 'offline' ? 'neutral' : 'amber'}>
                      <StatusDot status={c.status} /> {statusLabel[c.status] || c.status}
                    </Badge>
                  </div>
                </div>
              ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="text-sm font-bold text-ink-900">Активные подключения</h2>
            <Link to="/app/connections" className="text-xs font-semibold text-brand-600 hover:underline">Все →</Link>
          </div>
          {active.length === 0 ? <div className="px-5 py-10 text-center text-sm text-ink-400">Нет активных подключений</div> : (
            <div className="divide-y divide-ink-100">
              {active.slice(0, 5).map(a => <div key={a.connection_ref} className="flex items-center gap-3 px-5 py-3.5">
                <StatusDot status="active" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-800">{a.username} · {a.computer_name}</p>
                  <p className="text-[11px] text-ink-400">{a.mode === 'control' ? 'Управление' : 'Просмотр'} · {a.client_ip || '—'}</p>
                </div>
                <span className="flex items-center gap-1 font-mono text-xs text-ink-500"><Clock3 className="h-3.5 w-3.5" />{formatDuration(a.duration_seconds)}</span>
              </div>)}
            </div>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="text-sm font-bold text-ink-900">Последние события</h2>
            <Link to="/app/logs" className="text-xs font-semibold text-brand-600 hover:underline">Все →</Link>
          </div>
          {logs.length === 0 ? <div className="px-5 py-10 text-center text-sm text-ink-400">Журнал пуст</div> : (
            <div className="divide-y divide-ink-100">
              {logs.map(l => <div key={l.id} className="flex items-center gap-3 px-5 py-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink-100 text-ink-500"><Server className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-xs font-medium text-ink-800">{l.action}</p>
                  <p className="text-[11px] text-ink-400">{l.actor_username || 'система'} · {formatTime(l.created_at)}</p>
                </div>
                <Badge>{statusLabel[l.action.split('.')[1]] || l.action.split('.')[0]}</Badge>
              </div>)}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
