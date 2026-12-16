import { useCallback, useEffect, useState } from 'react'
import { Radio, Clock3, Ban, Monitor, RefreshCw, ShieldCheck } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import { Badge, Button, ConfirmDialog, EmptyState, LoadingState, StatusDot } from '@/components/ui'
import { connectionsApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import type { ActiveConnection, ConnectionLogEntry } from '@/types'
import { errorMessage, formatDate, formatDuration, statusLabel } from '@/utils/format'

export default function ConnectionsPage() {
  const { notify } = useToast()
  const [active, setActive] = useState<ActiveConnection[]>([])
  const [history, setHistory] = useState<ConnectionLogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [confirm, setConfirm] = useState<ActiveConnection | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [a, h] = await Promise.all([connectionsApi.active(), connectionsApi.history({ limit: 100 })])
      setActive(a.items); setHistory(h.items)
    } catch (err) { notify(errorMessage(err), 'error') }
    finally { setLoading(false) }
  }, [notify])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void load() }, 15000)
    return () => clearInterval(id)
  }, [load])

  const terminate = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      await connectionsApi.terminate(confirm.connection_ref)
      notify('Подключение завершено', 'success', confirm.computer_id)
      setConfirm(null)
      await load()
    } catch (err) { notify(errorMessage(err), 'error', confirm?.computer_id ?? null) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Административная панель" title="Подключения"
        description={`Сейчас активно ${active.length} подключений. Все пользователи работают с одним общим экраном.`}
        actions={<Button variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Обновить</Button>} />

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900"><StatusDot status={active.length ? 'active' : 'offline'} /> Активные сессии</h2>
          <span className="text-xs text-ink-400">обновлено {new Date().toLocaleTimeString('ru-RU')}</span>
        </div>
        {loading ? <LoadingState /> : active.length === 0 ? (
          <div className="p-6"><EmptyState icon={<Radio className="h-6 w-6" />} title="Нет активных подключений" description="Когда пользователь подключится к рабочему столу, сессия появится здесь." /></div>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-ink-100 bg-ink-50/60 text-[11px] font-bold uppercase tracking-wide text-ink-500">
                <tr><th className="px-5 py-3">Пользователь</th><th className="px-4 py-3">Компьютер</th><th className="px-4 py-3">Начало</th><th className="px-4 py-3">Длительность</th><th className="px-4 py-3">Права</th><th className="px-4 py-3">IP</th><th className="px-4 py-3 text-right">Действие</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {active.map(a => <tr key={a.connection_ref} className="hover:bg-ink-50/50">
                  <td className="px-5 py-3.5 font-semibold text-ink-800">{a.username}</td>
                  <td className="px-4 py-3.5 text-ink-600"><span className="flex items-center gap-1.5"><Monitor className="h-3.5 w-3.5 text-ink-400" />{a.computer_name}</span></td>
                  <td className="px-4 py-3.5 text-xs text-ink-500">{formatDate(a.connected_at)}</td>
                  <td className="px-4 py-3.5"><span className="flex items-center gap-1.5 font-mono text-xs text-ink-700"><Clock3 className="h-3.5 w-3.5 text-ink-400" />{formatDuration(a.duration_seconds)}</span></td>
                  <td className="px-4 py-3.5"><Badge tone={a.can_control ? 'blue' : 'amber'}>{a.can_control ? <ShieldCheck className="h-3 w-3" /> : null} {a.can_control ? 'Управление' : 'Просмотр'}</Badge></td>
                  <td className="px-4 py-3.5 font-mono text-xs text-ink-500">{a.client_ip || '—'}</td>
                  <td className="px-4 py-3.5 text-right"><Button variant="ghost" size="sm" onClick={() => setConfirm(a)}><Ban className="h-3.5 w-3.5 text-rose-600" /> Завершить</Button></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-ink-100 px-5 py-4"><h2 className="text-sm font-bold text-ink-900">История подключений</h2></div>
        {history.length === 0 ? <div className="p-6"><EmptyState icon={<Clock3 className="h-6 w-6" />} title="История пуста" /></div> : (
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="border-b border-ink-100 bg-ink-50/60 text-[11px] font-bold uppercase tracking-wide text-ink-500">
                <tr><th className="px-5 py-3">Пользователь</th><th className="px-4 py-3">Компьютер</th><th className="px-4 py-3">Подключение</th><th className="px-4 py-3">Длительность</th><th className="px-4 py-3">Статус</th><th className="px-4 py-3">IP</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {history.slice(0, 50).map(h => <tr key={h.id} className="hover:bg-ink-50/50">
                  <td className="px-5 py-3 font-medium text-ink-800">{h.username || `ID ${h.user_id}`}</td>
                  <td className="px-4 py-3 text-ink-600">{h.computer_name || `ID ${h.computer_id}`}</td>
                  <td className="px-4 py-3 text-xs text-ink-500">{formatDate(h.connected_at)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-600">{formatDuration(h.duration_seconds)}</td>
                  <td className="px-4 py-3"><Badge tone={h.status === 'active' ? 'green' : h.status === 'error' ? 'red' : 'neutral'}>{statusLabel[h.status] || h.status}</Badge></td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-500">{h.client_ip || '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog open={!!confirm} title="Завершить подключение?"
        message={`Сессия пользователя ${confirm?.username || ''} будет принудительно отключена от рабочего стола.`}
        loading={busy} onClose={() => setConfirm(null)} onConfirm={() => void terminate()} />
    </div>
  )
}
