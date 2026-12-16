import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, Copy, Download, Search, Trash2, FolderOpen } from 'lucide-react'
import { unwrap } from '../services/ipc'
import { api } from '../services/ipc'
import { formatTimestamp } from '../utils/time'
import { useApp } from '../App'
import WebAppPane from '../components/WebAppPane'
import Switch from '../components/Switch'

type Tab = 'web' | 'desktop' | 'computers' | 'all' | 'backend' | 'frontend' | 'nginx' | 'guac-proxy' | 'guacd' | 'db'

const TABS: { id: Tab; label: string }[] = [
  { id: 'web', label: 'Веб-журнал' },
  { id: 'computers', label: 'По компьютерам' },
  { id: 'desktop', label: 'Desktop App' },
  { id: 'all', label: 'Docker (все)' },
  { id: 'backend', label: 'Backend' },
  { id: 'frontend', label: 'Frontend' },
  { id: 'nginx', label: 'Nginx' },
  { id: 'guac-proxy', label: 'Guacamole Proxy' },
  { id: 'guacd', label: 'guacd' },
  { id: 'db', label: 'PostgreSQL' },
]

const MAX_LINES = 800

interface ComputerRow { id: number; name: string }
interface AuditRow {
  id: number
  actor_username?: string | null
  action: string
  details?: string | null
  created_at?: string | null
  computer_id?: number | null
  computer_name?: string | null
}

function auditDetails(entry: AuditRow): string {
  if (!entry.details) return '—'
  try {
    const value = JSON.parse(entry.details) as Record<string, unknown>
    if (entry.action === 'chat.message' || entry.action === 'chat.message_deleted') {
      const length = typeof value.length === 'number' ? ` (${value.length} симв.)` : ''
      return entry.action === 'chat.message' ? `Написал в чат${length}` : 'Удалил сообщение чата'
    }
    if (entry.action.startsWith('file.')) {
      const name = typeof value.file_name === 'string' ? value.file_name : '—'
      const size = typeof value.size === 'number' ? ` · ${value.size} B` : ''
      return `${entry.action}: ${name}${size}`
    }
    if (entry.action === 'notification') {
      const kind = typeof value.kind === 'string' ? value.kind : 'info'
      const message = typeof value.message === 'string' ? value.message : ''
      return `${kind}: ${message || '—'}`
    }
    return JSON.stringify(value)
  } catch { return entry.details }
}

function ComputerLogs() {
  const [items, setItems] = useState<AuditRow[]>([])
  const [computers, setComputers] = useState<ComputerRow[]>([])
  const [computerFilter, setComputerFilter] = useState('')
  const [action, setAction] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: '200' })
      if (query.trim()) params.set('q', query.trim())
      if (action) params.set('action', action)
      if (/^\d+$/.test(computerFilter)) params.set('computer_id', computerFilter)
      if (computerFilter === 'none') params.set('unassigned', 'true')
      const data = unwrap(await api.apiGet('/api/admin/logs?' + params.toString())) as { items: AuditRow[] }
      setItems(Array.isArray(data?.items) ? data.items : [])
    } catch (err) { setItems([]); console.error(String(err)) }
    finally { setLoading(false) }
  }, [action, computerFilter, query])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    void (async () => {
      try {
        const result = unwrap(await api.apiGet('/api/computers')) as ComputerRow[]
        setComputers(Array.isArray(result) ? result : [])
      } catch { /* per-PC filter can still show saved entries */ }
    })()
  }, [])

  const formatted = items.map(l => {
    const time = formatTimestamp(l.created_at)
    const pc = l.computer_name || (l.computer_id ? `ПК #${l.computer_id}` : '—')
    return `${time}  ${pc}  ${l.action}  ${l.actor_username || 'система'}  ${auditDetails(l)}`
  }).join('\n')

  return (
    <section className="card">
      <div className="card-head">
        <div className="row wrap" style={{ flex: 1, gap: 8 }}>
          <Search size={15} />
          <input className="input" style={{ maxWidth: 240 }} placeholder="Поиск…" value={query} onChange={e => setQuery(e.target.value)} />
          <select className="input" style={{ maxWidth: 180 }} value={computerFilter} onChange={e => setComputerFilter(e.target.value)} aria-label="Фильтр по компьютеру">
            <option value="">Все компьютеры</option>
            <option value="none">Без привязки к ПК</option>
            {computers.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
          </select>
          <select className="input" style={{ maxWidth: 190 }} value={action} onChange={e => setAction(e.target.value)}>
            <option value="">Все действия</option>
            <option value="chat.message">chat.message</option>
            <option value="file.upload">file.upload</option>
            <option value="file.download">file.download</option>
            <option value="file.delete">file.delete</option>
            <option value="notification">notification</option>
            <option value="remote.connect">remote.connect</option>
            <option value="remote.disconnect">remote.disconnect</option>
            <option value="remote.request">remote.request</option>
          </select>
        </div>
        <button className="btn small" disabled={loading} onClick={() => void load()}><RefreshCw /> Обновить</button>
      </div>
      <div className="card-body">
        <div className="log-output" style={{ whiteSpace: 'pre-wrap' }}>{formatted || (loading ? 'Загрузка…' : 'Записей нет')}</div>
        <p className="muted" style={{ fontSize: 11, marginTop: 8 }}>Отдельная история каждого ПК. Уведомления добавляются в журнал автоматически.</p>
      </div>
    </section>
  )
}

export default function LogsPage() {
  const { settings } = useApp()
  const serviceUrl = settings?.serviceUrl || 'http://127.0.0.1:80'
  const [tab, setTab] = useState<Tab>('web')
  const [lines, setLines] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [auto, setAuto] = useState(false)
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    if (tab === 'computers' || tab === 'web') { setLoading(false); return }
    setLoading(true)
    try {
      const data = tab === 'desktop'
        ? unwrap(await api.desktopLogs(600))
        : unwrap(await api.dockerLogs(tab, 400))
      setLines(String(data).split(/\r?\n/).filter(Boolean).slice(-MAX_LINES))
    } catch (err) { setLines([String(err)]) }
    finally { setLoading(false) }
  }, [tab])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!auto) return
    const id = setInterval(() => void load(), 5000)
    return () => clearInterval(id)
  }, [auto, load])
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end' }) }, [lines])

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim()
    if (!q) return lines
    return lines.filter(l => l.toLowerCase().includes(q))
  }, [lines, query])

  const exportLogs = () => {
    const blob = new Blob([filtered.join('\n')], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `remote-workspace-${tab}-${new Date().toISOString().slice(0, 10)}.log`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <div className="page-head">
        <div className="eyebrow">Диагностика</div>
        <h2>Журналы</h2>
        <p>Веб-журнал действий пользователей, отдельная история ПК и технические логи Desktop/Docker. Секреты автоматически маскируются.</p>
      </div>

      <div className="row wrap" style={{ marginBottom: 14 }}>
        {TABS.map(t => <button key={t.id} className={`btn small ${tab === t.id ? 'primary' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>

      {tab === 'web' ? <WebAppPane route="/app/logs" serviceUrl={serviceUrl} className="logs-webview" style={{ height: 'calc(100vh - 270px)', minHeight: 480 }} />
        : tab === 'computers' ? <ComputerLogs /> : <section className="card">
        <div className="card-head">
          <div className="row" style={{ flex: 1 }}>
            <Search size={15} />
            <input className="input" style={{ maxWidth: 320 }} placeholder="Поиск по логам…" value={query} onChange={e => setQuery(e.target.value)} />
            <span className="row muted" style={{ fontSize: 12 }}><Switch checked={auto} label="Автообновление" onChange={setAuto} /> Автообновление</span>
          </div>
          <button className="btn small" disabled={loading} onClick={() => void load()}><RefreshCw /> Обновить</button>
          <button className="btn small" onClick={() => { void navigator.clipboard?.writeText(filtered.join('\n')) }}><Copy /> Копировать</button>
          <button className="btn small" onClick={exportLogs}><Download /> Экспорт</button>
          <button className="btn small" onClick={() => setLines([])}><Trash2 /> Очистить вид</button>
          <button className="btn small" onClick={() => void api.openLogsFolder()}><FolderOpen /> Папка логов</button>
        </div>
        <div className="card-body">
          <div className="log-output">{filtered.length ? filtered.join('\n') : 'Записей нет'}<div ref={bottomRef} /></div>
          <p className="muted" style={{ fontSize: 11, marginTop: 8 }}>Показано {filtered.length} строк (лимит {MAX_LINES}). Очистка не удаляет системные файлы логов.</p>
        </div>
      </section>}
    </div>
  )
}
