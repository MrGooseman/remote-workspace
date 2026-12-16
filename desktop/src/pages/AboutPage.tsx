import { ShieldCheck, Monitor } from 'lucide-react'
import { useApp } from '../App'
import { api } from '../services/ipc'

export default function AboutPage() {
  const { settings } = useApp()
  return (
    <div>
      <div className="page-head"><div className="eyebrow">Информация</div><h2>О приложении</h2><p>Remote Workspace Desktop — управление сервисом без терминала.</p></div>
      <section className="card card-body">
        <div className="row"><div className="stat-icon"><Monitor size={20} /></div><div><h3 style={{ margin: 0 }}>{settings?.appName || 'Remote Workspace'}</h3><p className="muted" style={{ margin: '4px 0 0' }}>Desktop App v1.0.0 · Windows x64</p></div></div>
        <p style={{ lineHeight: 1.7, marginTop: 18 }}>
          Приложение управляет существующим Docker Compose проектом Remote Workspace и открывает веб-интерфейс во встроенном окне.
          Удалённый рабочий стол работает через Apache Guacamole и VNC. Никакие данные и контейнеры не удаляются при выходе.
        </p>
        <div className="notice info"><ShieldCheck size={14} /> Безопасная архитектура Electron: contextIsolation включён, Node.js в renderer недоступен, IPC ограничен заранее определёнными действиями.</div>
        <div className="row wrap">
          <button className="btn" onClick={() => void api.openLogsFolder()}>Папка логов</button>
          <button className="btn" onClick={() => void api.openExternal('https://github.com/')}>Проект на GitHub</button>
          <button className="btn" onClick={() => void api.openExternal('https://www.docker.com/products/docker-desktop/')}>Docker Desktop</button>
        </div>
      </section>
    </div>
  )
}
