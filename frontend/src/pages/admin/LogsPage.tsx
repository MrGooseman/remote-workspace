import { useEffect, useState } from 'react'
import { Search, ScrollText, RefreshCw } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import { Badge, Button, EmptyState, LoadingState } from '@/components/ui'
import { adminApi, computersApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import type { AuditEntry, Computer } from '@/types'
import { errorMessage, formatDate } from '@/utils/format'

function formatDetails(entry: AuditEntry): string {
  if (!entry.details) return '—'
  try {
    const value = JSON.parse(entry.details) as Record<string, unknown>
    const path = typeof value.path === 'string' ? value.path : ''
    const label = typeof value.label === 'string' ? value.label : ''
    const ip = typeof value.ip === 'string' ? value.ip : ''
    if (entry.action === 'page.view') return `Открыл ${path || label || 'страницу'}${ip ? ` · IP ${ip}` : ''}`
    if (entry.action === 'ui.click') return `Нажал «${label || 'элемент'}»${path ? ` · ${path}` : ''}${ip ? ` · IP ${ip}` : ''}`
    if (entry.action === 'form.submit') return `Отправил ${label || 'form'}${path ? ` · ${path}` : ''}${ip ? ` · IP ${ip}` : ''}`
    if (entry.action === 'notification') {
      const kind = typeof value.kind === 'string' ? value.kind : 'info'
      const message = typeof value.message === 'string' ? value.message : ''
      return `${kind}: ${message || '—'}`
    }
    if (entry.action === 'remote.request') return `Запрос подключения${typeof value.mode === 'string' ? ` · ${value.mode}` : ''}${ip ? ` · IP ${ip}` : ''}`
    if (entry.action === 'remote.connect') return `Подключился${value.can_control === true ? ' · управление' : value.can_control === false ? ' · просмотр' : ''}`
    if (entry.action === 'remote.disconnect') return `Отключился${value.error === true ? ' · error' : ''}`
    if (entry.action === 'chat.message') return `Написал в чат${typeof value.length === 'number' ? ` (${value.length} симв.)` : ''}`
    if (entry.action === 'chat.message_deleted') return 'Удалил сообщение чата'
    if (entry.action === 'file.upload') return `Загрузил файл «${typeof value.file_name === 'string' ? value.file_name : '—'}»${typeof value.size === 'number' ? ` · ${value.size} B` : ''}`
    if (entry.action === 'file.download') return `Скачал файл «${typeof value.file_name === 'string' ? value.file_name : '—'}»`
    if (entry.action === 'file.delete') return `Удалил файл «${typeof value.file_name === 'string' ? value.file_name : '—'}»`
    return JSON.stringify(value)
  } catch { return entry.details }
}

export default function LogsPage() {
  const { notify } = useToast()
  const [items, setItems] = useState<AuditEntry[]>([])
  const [computers, setComputers] = useState<Computer[]>([])
  const [q, setQ] = useState('')
  const [action, setAction] = useState('')
  const [computerFilter, setComputerFilter] = useState('')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const r = await adminApi.logs({
        q: q || undefined,
        action: action || undefined,
        computer_id: /^\d+$/.test(computerFilter) ? Number(computerFilter) : undefined,
        unassigned: computerFilter === 'none' ? true : undefined,
        limit: 200,
      })
      setItems(r.items)
    } catch (err) { notify(errorMessage(err), 'error') }
    finally { setLoading(false) }
  }

  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t) }, [q, action, computerFilter]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { computersApi.list().then(setComputers).catch(() => { /* filters remain usable */ }) }, [])

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Административная панель" title="Журналы"
        description="Отдельная история каждого ПК, уведомления, подключения и административные действия. Пароли и токены никогда не сохраняются."
        actions={<Button variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Обновить</Button>} />

      <div className="card flex flex-wrap gap-3 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input className="input pl-10" placeholder="Поиск по журналу…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <select className="input w-56" value={action} onChange={e => setAction(e.target.value)}>
          <option value="">Все действия</option>
          {['page.view', 'ui.click', 'form.submit', 'chat.message', 'chat.message_deleted', 'file.upload', 'file.download', 'file.delete', 'notification', 'remote.connect', 'remote.disconnect', 'remote.request', 'admin.computer_created', 'admin.computer_updated', 'admin.computer_deleted', 'admin.connection_terminated', 'auth.login_success', 'auth.login_failed', 'auth.logout', 'admin.user_created', 'admin.user_updated', 'admin.user_deleted', 'admin.password_reset', 'admin.sessions_reset', 'user.locked', 'user.unlocked'].map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <select className="input w-56" value={computerFilter} onChange={e => setComputerFilter(e.target.value)} aria-label="Фильтр по компьютеру">
          <option value="">Все компьютеры</option>
          <option value="none">Без привязки к ПК</option>
          {computers.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select>
      </div>

      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon={<ScrollText className="h-6 w-6" />} title="Событий не найдено" description="Измените фильтры или проверьте журнал позже." />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-ink-100 bg-ink-50/60 text-[11px] font-bold uppercase tracking-wide text-ink-500">
                <tr><th className="px-5 py-3">Время</th><th className="px-4 py-3">ПК</th><th className="px-4 py-3">Действие</th><th className="px-4 py-3">Пользователь</th><th className="px-4 py-3">Детали</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {items.map(l => <tr key={l.id} className="hover:bg-ink-50/50">
                  <td className="whitespace-nowrap px-5 py-3 text-xs text-ink-500">{formatDate(l.created_at)}</td>
                  <td className="px-4 py-3 font-medium text-ink-700">{l.computer_name || (l.computer_id ? `ПК #${l.computer_id}` : '—')}</td>
                  <td className="px-4 py-3"><Badge tone={l.action.includes('failed') || l.action.includes('locked') || l.details?.includes('"kind":"error"') ? 'red' : l.action.includes('success') || l.action.includes('connect') ? 'green' : 'neutral'}>{l.action}</Badge></td>
                  <td className="px-4 py-3 font-medium text-ink-700">{l.actor_username || 'система'}</td>
                  <td className="max-w-[420px] truncate px-4 py-3 font-mono text-xs text-ink-500" title={l.details || ''}>{formatDetails(l)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
