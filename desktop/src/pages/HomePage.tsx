import { useEffect, useState } from 'react'
import {
  Play, Square, RotateCw, ExternalLink, Monitor, Server, Activity, Radio,
  ShieldCheck, AlertTriangle, CheckCircle2, RefreshCw, ScrollText, Settings, History,
} from 'lucide-react'
import { useApp, Modal } from '../App'
import { api } from '../services/ipc'
import type { AuditEvent } from '../types'
import { formatClock, formatTimestamp } from '../utils/time'

const stateMeta: Record<string, { label: string; tone: string }> = {
  running: { label: 'Запущен', tone: 'green' },
  stopped: { label: 'Остановлен', tone: '' },
  starting: { label: 'Запускается', tone: 'amber' },
  error: { label: 'Ошибка', tone: 'red' },
  unknown: { label: 'Неизвестно', tone: 'amber' },
}

export default function HomePage() {
  const { status, busy, output, runService, refreshStatus, go, openWeb, settings } = useApp()
  const [docker, setDocker] = useState<any>(null)
  const [ports, setPorts] = useState<Record<string, boolean>>({})
  const [events, setEvents] = useState<AuditEvent[]>([])
  const [confirm, setConfirm] = useState<'start' | 'stop' | 'restart' | null>(null)
  const [stats, setStats] = useState<{ users: number; active: number } | null>(null)

  useEffect(() => {
    void api.dockerCheck().then(r => setDocker(r.data)).catch(() => {})
    void api.dockerPorts().then(r => setPorts(r.data || {})).catch(() => {})
  }, [])

  useEffect(() => {
    const load = async () => {
      if (status?.state !== 'running') { setEvents([]); setStats(null); return }
      try {
        const [logs, active] = await Promise.all([
          api.apiGet('/api/admin/logs'), api.apiGet('/api/connections/active'),
        ])
        if (logs.ok) setEvents((logs.data as any)?.items?.slice(0, 6) || [])
        setStats({ users: 0, active: active.ok ? (active.data as any)?.total || 0 : 0 })
      } catch { /* optional data */ }
    }
    void load()
  }, [status?.state])

  const state = status?.state || 'unknown'
  const meta = stateMeta[state] || stateMeta.unknown
  const containers = status?.containers || []
  const healthy = containers.filter(c => /healthy/i.test(c.health)).length

  const serviceCards = [
    { name: 'Remote Workspace', value: status?.external ? 'Внешний режим' : meta.label, tone: status?.external ? 'green' : meta.tone, icon: Activity, detail: formatClock(status?.checkedAt) },
    { name: 'Backend API', value: containerState('backend'), tone: containerTone('backend'), icon: Server, detail: 'FastAPI · :8000' },
    { name: 'Frontend / Nginx', value: containerState('nginx'), tone: containerTone('nginx'), icon: Monitor, detail: 'Веб-интерфейс · :80' },
    { name: 'Guacamole', value: containerState('guacd'), tone: containerTone('guacd'), icon: ExternalLink, detail: 'guacd · :4822' },
    { name: 'guac-proxy', value: containerState('guac-proxy'), tone: containerTone('guac-proxy'), icon: Radio, detail: 'WebSocket туннель' },
    { name: 'Удалённый ПК', value: remoteState(), tone: remoteTone(), icon: Monitor, detail: settings?.remoteHost || 'не настроен' },
    { name: 'Активные подключения', value: String(stats?.active ?? 0), tone: 'blue', icon: Radio, detail: 'одновременных сессий' },
    { name: 'Состояние здоровья', value: `${healthy}/${containers.length || 0}`, tone: healthy ? 'green' : '', icon: ShieldCheck, detail: 'health checks' },
  ]

  function containerState(name: string) {
    const c = containers.find(x => x.service === name)
    if (!c) return 'нет'
    return /running|up/i.test(c.state) ? 'Работает' : c.state
  }
  function containerTone(name: string) {
    const c = containers.find(x => x.service === name)
    if (!c) return ''
    return /healthy/i.test(c.health) ? 'green' : /running|up/i.test(c.state) ? 'amber' : 'red'
  }
  function remoteState() { return state === 'running' ? 'Проверьте в кабинете' : 'Сервис остановлен' }
  function remoteTone() { return state === 'running' ? 'amber' : '' }

  const doConfirm = () => {
    const op = confirm
    setConfirm(null)
    if (op) void runService(op)
  }

  return (
    <div>
      <div className="page-head">
        <div className="eyebrow">Обзор</div>
        <h2>Главная</h2>
        <p>Управляйте сервисом Remote Workspace и следите за его состоянием.</p>
      </div>

      {status?.external && <div className="notice ok"><ShieldCheck size={14} /> Сервис запущен во внешнем режиме (без Docker). Управление контейнерами недоступно, но веб-интерфейс и Remote Workspace работают.</div>}
      {state === 'error' && <div className="notice error"><AlertTriangle size={14} /> {status?.error || 'Ошибка сервиса'}</div>}
      {docker && !docker.installed && !status?.external && (
        <div className="notice warn">
          <AlertTriangle size={14} /> Для работы Remote Workspace необходимо установить Docker Desktop.
          <button className="btn small" style={{ marginLeft: 10 }} onClick={() => void api.openExternal('https://www.docker.com/products/docker-desktop/')}>Открыть официальный сайт Docker</button>
        </div>
      )}
      {docker?.installed && !docker?.engine && !status?.external && (
        <div className="notice warn"><AlertTriangle size={14} /> Docker установлен, но Engine не запущен. Запустите Docker Desktop и нажмите «Проверить».</div>
      )}
      {status?.state !== 'running' && Object.values(ports).some(Boolean) && (
        <div className="notice info"><AlertTriangle size={14} /> Некоторые порты заняты: {Object.entries(ports).filter(([, used]) => used).map(([p]) => p).join(', ')}. Это может помешать запуску.</div>
      )}

      <div className="grid cols-4">
        {serviceCards.map((card, i) => (
          <div className="card stat" key={i}>
            <div className="stat-top"><div className={`stat-icon ${card.tone}`}><card.icon size={18} /></div><span className={`badge ${card.tone}`}>{card.value}</span></div>
            <div className="stat-value">{card.value}</div>
            <div className="stat-label">{card.name} · {card.detail}</div>
          </div>
        ))}
      </div>

      <div className="grid cols-2" style={{ marginTop: 16 }}>
        <section className="card">
          <div className="card-head"><h3>Управление сервисом</h3><span className="spacer" /><button className="btn small" onClick={() => void refreshStatus()}><RefreshCw /> Обновить</button></div>
          <div className="card-body row wrap">
            <button className="btn primary" disabled={!!busy || state === 'running'} onClick={() => setConfirm('start')}><Play /> Запустить сервис</button>
            <button className="btn" disabled={!!busy || state !== 'running'} onClick={() => setConfirm('stop')}><Square /> Остановить сервис</button>
            <button className="btn" disabled={!!busy || state !== 'running'} onClick={() => setConfirm('restart')}><RotateCw /> Перезапустить</button>
          </div>
          <div className="card-body row wrap" style={{ borderTop: '1px solid var(--border)' }}>
            <button className="btn" onClick={() => openWeb('/app', 'workspace')}><ExternalLink /> Открыть Remote Workspace</button>
            <button className="btn" onClick={() => go('remote')}><Monitor /> Подключиться к удалённому ПК</button>
            {settings?.role !== 'user' && <button className="btn" onClick={() => openWeb('/app/users', 'users')}><ShieldCheck /> Открыть админ-панель</button>}
            <button className="btn ghost" onClick={() => go('services')}><Server /> Службы</button>
            <button className="btn ghost" onClick={() => openWeb('/app/history', 'history')}><History /> История</button>
            <button className="btn ghost" onClick={() => go('settings')}><Settings /> Настройки</button>
            <button className="btn ghost" onClick={() => go('logs')}><ScrollText /> Посмотреть логи</button>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h3>Последние события</h3><span className="spacer" /><span className="muted" style={{ fontSize: 12 }}>журнал сервиса</span></div>
          <div className="card-body" style={{ maxHeight: 330, overflow: 'auto' }}>
            {events.length === 0 ? <p className="muted">Событий пока нет. Запустите сервис и подключитесь к рабочему столу.</p> : events.map(e => (
              <div className="event" key={e.id}>
                <div className="event-icon">{/fail|error|lock/i.test(e.action) ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}</div>
                <div><div className="event-title">{e.action}</div><div className="event-meta">{e.actor_username || 'система'} · {formatTimestamp(e.created_at)}</div></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {busy && <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h3>Выполняется: {busy}</h3></div>
        <div className="card-body"><div className="log-output" style={{ height: 180 }}>{output.join('') || 'Ожидание вывода…'}</div></div>
      </section>}

      {confirm && <Modal
        title={confirm === 'start' ? 'Запустить сервис?' : confirm === 'stop' ? 'Остановить сервис?' : 'Перезапустить сервис?'}
        message={confirm === 'stop'
          ? 'Все активные подключения к удалённому рабочему столу будут завершены. Контейнеры и данные (volumes, база данных) не удаляются.'
          : confirm === 'restart'
            ? 'Сервис будет остановлен и запущен заново. Активные подключения завершатся. Данные не удаляются.'
            : 'Будет запущен существующий Docker Compose проект Remote Workspace.'}
        confirmLabel={confirm === 'start' ? 'Запустить' : confirm === 'stop' ? 'Остановить' : 'Перезапустить'}
        danger={confirm !== 'start'}
        onConfirm={doConfirm}
        onClose={() => setConfirm(null)}
      />}
    </div>
  )
}
