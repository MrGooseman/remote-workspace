import { useEffect, useState } from 'react'
import { RefreshCw, ScrollText, RotateCw, Server } from 'lucide-react'
import { useApp } from '../App'
import { api, unwrap } from '../services/ipc'
import type { ContainerInfo } from '../types'

const LABELS: Record<string, string> = {
  backend: 'Backend API', frontend: 'Frontend', nginx: 'Nginx',
  'guac-proxy': 'Guacamole Proxy', guacd: 'guacd', db: 'PostgreSQL',
}

export default function ServicesPage() {
  const { status, refreshStatus, go } = useApp()
  const [logsFor, setLogsFor] = useState<string | null>(null)
  const [logText, setLogText] = useState('')
  const [busyService, setBusyService] = useState<string | null>(null)

  useEffect(() => { void refreshStatus() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const showLogs = async (service: string) => {
    setLogsFor(service)
    setLogText('Загрузка…')
    try { setLogText(unwrap(await api.dockerLogs(service, 200))) }
    catch (err) { setLogText(String(err)) }
  }

  const restart = async (service: string) => {
    setBusyService(service)
    try {
      // Only compose-level restart is exposed; restarting a single container
      // would be unsafe for dependent services.
      const off = api.onDockerOutput(() => {})
      const res = await api.dockerRestart()
      off()
      if (!res.ok) throw new Error(res.error)
      await refreshStatus()
    } catch (err) { setLogText(String(err)); setLogsFor(service) }
    finally { setBusyService(null) }
  }

  const containers: ContainerInfo[] = status?.containers || []

  return (
    <div>
      <div className="page-head">
        <div className="eyebrow">Инфраструктура</div>
        <h2>Службы</h2>
        <p>Состояние контейнеров Docker Compose и их журналы.</p>
      </div>

      {status?.external && <div className="notice info">Сервисы запущены внешним способом (без Docker). Управление контейнерами недоступно; используйте веб-интерфейс Remote Workspace.</div>}
      {!status?.docker?.installed && !status?.external && <div className="notice error">Docker не установлен. Установите Docker Desktop, чтобы управлять службами.</div>}
      {status?.docker?.installed && !status?.docker?.engine && !status?.external && <div className="notice warn">Docker Engine недоступен. Запустите Docker Desktop.</div>}

      <section className="card">
        <div className="card-head"><h3>Контейнеры</h3><span className="spacer" /><button className="btn small" onClick={() => void refreshStatus()}><RefreshCw /> Обновить статус</button></div>
        {containers.length === 0 ? (
          <div className="card-body muted">Контейнеры не найдены. Запустите сервис на главной странице.</div>
        ) : (
          <table>
            <thead><tr><th>Служба</th><th>Статус</th><th>Health</th><th>Порты</th><th>Контейнер</th><th style={{ textAlign: 'right' }}>Действия</th></tr></thead>
            <tbody>
              {containers.map(c => (
                <tr key={c.name}>
                  <td><div className="row"><Server size={15} /> <b>{LABELS[c.service] || c.service}</b></div></td>
                  <td><span className={`badge ${/running|up/i.test(c.state) ? 'green' : 'red'}`}>{c.status || c.state}</span></td>
                  <td><span className={`badge ${/healthy/i.test(c.health) ? 'green' : c.health ? 'amber' : ''}`}>{c.health || 'нет проверки'}</span></td>
                  <td className="mono muted">{c.ports || '—'}</td>
                  <td className="mono muted">{c.name}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn small" onClick={() => void showLogs(c.service)}><ScrollText /> Логи</button>
                      <button className="btn small" disabled={!!busyService} onClick={() => void restart(c.service)}><RotateCw /> Перезапуск</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="notice info" style={{ marginTop: 16 }}>
        Перезапуск выполняется на уровне Compose: он безопасен для зависимых служб. Произвольные Docker-команды через интерфейс недоступны.
      </div>

      {logsFor && (
        <section className="card" style={{ marginTop: 16 }}>
          <div className="card-head"><h3>Логи: {LABELS[logsFor] || logsFor}</h3><span className="spacer" />
            <button className="btn small" onClick={() => void showLogs(logsFor)}><RefreshCw /> Обновить</button>
            <button className="btn small" onClick={() => { void navigator.clipboard?.writeText(logText) }}>Копировать</button>
            <button className="btn small" onClick={() => setLogsFor(null)}>Закрыть</button>
          </div>
          <div className="card-body"><div className="log-output">{logText}</div></div>
        </section>
      )}

      <button className="btn ghost" style={{ marginTop: 14 }} onClick={() => go('logs')}>Открыть раздел «Журналы» →</button>
    </div>
  )
}
