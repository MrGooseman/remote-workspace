import { useEffect, useState } from 'react'
import { FolderOpen, RefreshCw, CheckCircle2, AlertTriangle, Save, RotateCcw, ShieldCheck, ExternalLink } from 'lucide-react'
import { SectionTitle } from '../App'
import { useApp } from '../App'
import { api, unwrap } from '../services/ipc'
import type { DesktopSettings } from '../types'
import Switch from '../components/Switch'

export default function SettingsPage() {
  const { settings, saveSettings, notify } = useApp()
  const [form, setForm] = useState<DesktopSettings | null>(settings)
  const [checks, setChecks] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => { setForm(settings) }, [settings])

  if (!form) return <p className="muted">Загрузка настроек…</p>

  const set = <K extends keyof DesktopSettings>(key: K, value: DesktopSettings[K]) =>
    setForm(prev => prev ? { ...prev, [key]: value } : prev)

  const runCheck = async (kind: 'config' | 'docker' | 'connection') => {
    setBusy(true)
    try {
      if (kind === 'config') {
        const project = unwrap(await api.dockerProject(form.projectPath))
        const env = unwrap(await api.dockerEnv(form.projectPath))
        setChecks(prev => ({ ...prev, config: project.composeExists
          ? `Конфигурация найдена. .env: ${env.exists ? 'есть' : 'отсутствует'},missing: ${env.missing.length}`
          : project.error || 'Конфигурация не найдена' }))
      }
      if (kind === 'docker') {
        const d = unwrap(await api.dockerCheck())
        setChecks(prev => ({ ...prev, docker: d.installed
          ? `Docker: ${d.dockerVersion}. Engine: ${d.engine ? 'доступен' : 'недоступен'}. Compose: ${d.compose ? 'доступен' : 'нет'}.`
          : 'Для работы Remote Workspace необходимо установить Docker Desktop' }))
      }
      if (kind === 'connection') {
        const r = unwrap(await api.httpCheck(form.serviceUrl))
        setChecks(prev => ({ ...prev, connection: r.ok ? 'Сервис отвечает' : 'Сервис недоступен' }))
      }
    } catch (err) { notify(String(err), 'error') }
    finally { setBusy(false) }
  }

  const applyWindowSize = async (preset: string) => {
    const match = preset.match(/^(\d+)x(\d+)$/)
    if (!match) return
    const res = await api.setWindowSize(Number(match[1]), Number(match[2]))
    if (!res.ok) notify(res.error || 'Не удалось изменить размер окна', 'error')
  }

  const saveAndClose = async () => {
    await saveSettings(form)
    await applyWindowSize(form.windowSize)
  }

  const pickFolder = async () => {
    try {
      const p = unwrap(await api.chooseProject())
      if (p) set('projectPath', p)
    } catch (err) { notify(String(err), 'error') }
  }

  return (
    <div>
      <div className="page-head">
        <div className="eyebrow">Приложение</div>
        <h2>Настройки</h2>
        <p>Все настройки хранятся локально в профиле пользователя Windows. Секреты не отображаются.</p>
      </div>

      <SectionTitle>Общие</SectionTitle>
      <section className="card card-body">
        <div className="grid cols-2">
          <label className="field"><span className="field-label">Название приложения</span><input className="input" value={form.appName} onChange={e => set('appName', e.target.value)} /></label>
          <label className="field"><span className="field-label">Тема</span>
            <select className="select" value={form.theme} onChange={e => set('theme', e.target.value as DesktopSettings['theme'])}>
              <option value="light">Светлая</option><option value="dark">Тёмная (экспериментально)</option>
            </select>
          </label>
          <label className="field"><span className="field-label">Размер окна</span>
            <select className="select" value={form.windowSize} onChange={e => set('windowSize', e.target.value)}>
              <option value="800x600">800 × 600 (4:3)</option>
              <option value="1024x768">1024 × 768 (4:3)</option>
              <option value="1280x720">1280 × 720 (16:9)</option>
              <option value="1280x800">1280 × 800 (16:10)</option>
              <option value="1280x1024">1280 × 1024 (5:4)</option>
              <option value="1366x768">1366 × 768 (16:9)</option>
              <option value="1440x900">1440 × 900 (16:10)</option>
              <option value="1600x900">1600 × 900 (16:9)</option>
              <option value="1920x1080">1920 × 1080 (16:9)</option>
              <option value="2560x1440">2560 × 1440 (16:9)</option>
            </select>
          </label>
          <label className="field"><span className="field-label">Язык интерфейса</span>
            <select className="select" value={form.language} onChange={e => set('language', e.target.value as DesktopSettings['language'])}>
              <option value="ru">Русский</option><option value="en">English (базовая)</option>
            </select>
          </label>
          <label className="field"><span className="field-label">Режим отображения разделов</span>
            <select className="select" value={form.role} onChange={e => set('role', e.target.value as DesktopSettings['role'])}>
              <option value="admin">Администратор (все разделы)</option><option value="user">Пользователь (основные разделы)</option>
            </select>
          </label>
        </div>
        <div className="check-row"><label>Запускать приложение вместе с Windows</label><Switch checked={form.launchAtLogin} label="Запускать приложение вместе с Windows" onChange={v => set('launchAtLogin', v)} /></div>
        <div className="check-row"><label>Сворачивать в системный трей</label><Switch checked={form.minimizeToTray} label="Сворачивать в системный трей" onChange={v => set('minimizeToTray', v)} /></div>
        <div className="check-row"><label>Показывать уведомления</label><Switch checked={form.notifications} label="Показывать уведомления" onChange={v => set('notifications', v)} /></div>
        <label className="field" style={{ marginTop: 12 }}><span className="field-label">Поведение при закрытии окна</span>
          <select className="select" value={form.closeBehavior} onChange={e => set('closeBehavior', e.target.value as DesktopSettings['closeBehavior'])}>
            <option value="tray">Сворачивать в трей (рекомендуется)</option>
            <option value="ask">Спрашивать</option>
            <option value="quit">Завершать приложение</option>
          </select>
        </label>
      </section>

      <SectionTitle>Сервис</SectionTitle>
      <section className="card card-body">
        <label className="field"><span className="field-label">Папка проекта Remote Workspace</span>
          <div className="row"><input className="input" value={form.projectPath} onChange={e => set('projectPath', e.target.value)} /><button className="btn" onClick={() => void pickFolder()}><FolderOpen /> Выбрать</button></div>
        </label>
        <div className="grid cols-2">
          <label className="field"><span className="field-label">Путь к docker-compose.yml</span><input className="input" value={form.composePath} onChange={e => set('composePath', e.target.value)} /></label>
          <label className="field"><span className="field-label">Адрес сервиса</span><input className="input" value={form.serviceUrl} onChange={e => set('serviceUrl', e.target.value)} /></label>
          <label className="field"><span className="field-label">Backend URL</span><input className="input" value={form.backendUrl} onChange={e => set('backendUrl', e.target.value)} /></label>
          <label className="field"><span className="field-label">Frontend URL</span><input className="input" value={form.frontendUrl} onChange={e => set('frontendUrl', e.target.value)} /></label>
        </div>
        <div className="row wrap">
          <button className="btn" disabled={busy} onClick={() => void runCheck('config')}><CheckCircle2 /> Проверить конфигурацию</button>
          <button className="btn" disabled={busy} onClick={() => void runCheck('docker')}><RefreshCw /> Проверить Docker</button>
          <button className="btn" disabled={busy} onClick={() => void runCheck('connection')}><ExternalLink /> Проверить подключение</button>
          <button className="btn ghost" onClick={() => void api.openProjectFolder()}><FolderOpen /> Открыть папку проекта</button>
        </div>
        {Object.entries(checks).map(([k, v]) => <div key={k} className={`notice ${/необходимо|недоступен|не найден/i.test(v) ? 'warn' : 'ok'}`} style={{ marginTop: 10 }}><b>{k}:</b> {v}</div>)}
      </section>

      <SectionTitle>Подключение к удалённому ПК</SectionTitle>
      <section className="card card-body">
        <div className="grid cols-2">
          <label className="field"><span className="field-label">Адрес удалённого ПК (информационно)</span><input className="input" value={form.remoteHost} onChange={e => set('remoteHost', e.target.value)} placeholder="10.10.0.20" /></label>
          <label className="field"><span className="field-label">Порт VNC</span><input className="input" type="number" value={form.remotePort} onChange={e => set('remotePort', Number(e.target.value))} /></label>
          <label className="field"><span className="field-label">Масштаб по умолчанию</span>
            <select className="select" value={form.defaultScale} onChange={e => set('defaultScale', Number(e.target.value))}>
              <option value={1}>100%</option><option value={0.9}>90%</option><option value={0.8}>80%</option>
            </select>
          </label>
          <div className="check-row"><label>Открывать рабочий стол на весь экран</label><Switch checked={form.fullscreenOnConnect} label="Открывать рабочий стол на весь экран" onChange={v => set('fullscreenOnConnect', v)} /></div>
          <div className="check-row"><label>Автоматическое переподключение</label><Switch checked={form.autoReconnect} label="Автоматическое переподключение" onChange={v => set('autoReconnect', v)} /></div>
        </div>
        <p className="muted">Реальные адрес и порт задаются на странице «Компьютеры» веб-интерфейса. Здесь значения только для справки.</p>
      </section>

      <SectionTitle>Безопасность</SectionTitle>
      <section className="card card-body">
        <div className="check-row"><label>HTTPS включён <small>Включите после настройки сертификатов в nginx</small></label><Switch checked={form.httpsEnabled} label="HTTPS включён" onChange={v => set('httpsEnabled', v)} /></div>
        <div className="notice info"><ShieldCheck size={14} /> Пароли, токены и VNC-секреты не хранятся в настройках приложения и не передаются в интерфейс. Рабочий стол открывается через существующую Guacamole-интеграцию.</div>
        <div className="notice warn"><AlertTriangle size={14} /> Не открывайте VNC-порт Windows 7 в интернет. Используйте VPN или изолированную сеть.</div>
      </section>

      <div className="row wrap" style={{ marginTop: 20 }}>
        <button className="btn primary" onClick={() => void saveAndClose()}><Save /> Сохранить настройки</button>
        <button className="btn" onClick={() => { void api.resetSettings().then(r => { if (r.data) setForm(r.data as DesktopSettings) }) }}><RotateCcw /> Сбросить настройки</button>
      </div>
    </div>
  )
}
