import { useCallback, useEffect, useState } from 'react'
import { Monitor, RefreshCw, Play, LogIn, Radio, AlertTriangle } from 'lucide-react'
import { useApp } from '../App'
import { api } from '../services/ipc'
import type { ActiveConnection, Computer } from '../types'

export default function RemotePage() {
  const { status, settings, notify, openWeb } = useApp()
  const isAdmin = settings?.role !== 'user'
  const [computers, setComputers] = useState<Computer[]>([])
  const [active, setActive] = useState<ActiveConnection[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (status?.state !== 'running') {
      setComputers([]); setActive([])
      setError('Сервис не запущен. Запустите его на главной странице.')
      return
    }
    setLoading(true)
    try {
      const [c, a] = await Promise.all([
        api.apiGet('/api/computers/assigned'),
        api.apiGet(isAdmin ? '/api/connections/active' : '/api/connections/active/mine'),
      ])
      if (!c.ok) throw new Error(c.error || 'Не удалось получить список компьютеров')
      setComputers((c.data as any)?.slice?.(0, 20) || [])
      if (a.ok) {
        const rows = (a.data as any)?.items
        setActive(Array.isArray(rows) ? rows.slice(0, 10) : (a.data as any)?.slice?.(0, 10) || [])
      }
      setError('')
    } catch (err) {
      setError(String(err))
    } finally { setLoading(false) }
  }, [status?.state, isAdmin])

  useEffect(() => { void load() }, [load])

  const connect = (id: number) => {
    // The web page creates the ticket itself; open it inside this same window.
    openWeb(`/desktop/${id}`, 'workspace')
    notify('Подключение открыто в общем окне', 'success')
  }

  const openDashboard = () => openWeb('/app', 'workspace')

  return (
    <div>
      <div className="page-head">
        <div className="eyebrow">Рабочее пространство</div>
        <h2>Компьютеры и подключение</h2>
        <p>Администратор и пользователь подключаются к общему рабочему столу из этого окна.</p>
      </div>

      {error && <div className="notice warn"><AlertTriangle size={14} /> {error}
        <button className="btn small" style={{ marginLeft: 10 }} onClick={openDashboard}>Войти в веб-интерфейс</button>
      </div>}

      <section className="card">
        <div className="card-head">
          <h3>Доступные компьютеры</h3>
          <span className="spacer" />
          <button className="btn small" disabled={loading} onClick={() => void load()}><RefreshCw /> Обновить</button>
        </div>
        {computers.length === 0 ? (
          <div className="card-body muted">Компьютеры не найдены. Добавьте их в веб-интерфейсе.</div>
        ) : (
          <div className="grid cols-3" style={{ padding: 14 }}>
            {computers.map(c => {
              const mine = active.find(a => a.computer_id === c.id)
              return (
                <div key={c.id} className="card" style={{ padding: 14 }}>
                  <div className="row">
                    <div className="stat-icon"><Monitor size={16} /></div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 650 }}>{c.name}</div>
                      <div className="mono muted" style={{ fontSize: 11 }}>{c.host}:{c.port} · {c.protocol.toUpperCase()}</div>
                    </div>
                    <span className={`badge ${c.status === 'online' ? 'green' : ''}`}>
                      <span className={`dot ${c.status === 'online' ? 'green' : ''}`} /> {c.status}
                    </span>
                  </div>
                  <div className="row" style={{ marginTop: 12 }}>
                    <button className="btn primary small" onClick={() => connect(c.id)}><Play /> Подключиться</button>
                    {mine && <span className="badge blue"><Radio size={11} /> {mine.username}</span>}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="notice info" style={{ marginTop: 14 }}>
        <LogIn size={14} /> Если список пуст или отображается ошибка 401 — войдите один раз в веб-интерфейс внутри этого окна. Сессия сохранится.
      </div>
    </div>
  )
}
