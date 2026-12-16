import { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle, Play, ArrowRight, FolderOpen, ShieldCheck, RefreshCw } from 'lucide-react'
import { useApp } from '../App'
import { api, unwrap } from '../services/ipc'
import type { DockerCheck, EnvCheck } from '../types'

type Results = {
  docker?: DockerCheck
  project?: { exists: boolean; composeExists: boolean; envExists: boolean; error?: string }
  env?: EnvCheck
  ports?: Record<string, boolean>
  http?: { ok: boolean; status: number }
  generated?: string[]
}

export default function WizardPage() {
  const { settings, saveSettings, go, notify } = useApp()
  const [step, setStep] = useState(0)
  const [results, setResults] = useState<Results>({})
  const [running, setRunning] = useState(false)
  const [output, setOutput] = useState<string[]>([])

  const runChecks = async () => {
    setRunning(true)
    try {
      const [docker, project, env, ports] = await Promise.all([
        api.dockerCheck(), api.dockerProject(settings?.projectPath), api.dockerEnv(settings?.projectPath), api.dockerPorts(),
      ])
      setResults(prev => ({
        ...prev,
        docker: docker.data,
        project: project.data,
        env: env.data,
        ports: ports.data,
      }))
    } catch (err) { notify(String(err), 'error') }
    finally { setRunning(false) }
  }

  useEffect(() => {
    if (step === 1) void runChecks()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const generate = async () => {
    try {
      const r = unwrap(await api.dockerGenerateEnv(settings?.projectPath))
      if (!r.created) throw new Error(r.error || 'Не удалось создать .env')
      setResults(prev => ({ ...prev, env: { exists: true, missing: [], templateExists: true, secretsStatus: {} }, generated: r.generated }))
      notify('Конфигурация создана. Секреты сгенерированы локально.', 'success')
    } catch (err) { notify(String(err), 'error') }
  }

  const chooseFolder = async () => {
    const r = await api.chooseProject()
    if (r.ok && r.data) await saveSettings({ projectPath: r.data })
  }

  const start = async () => {
    setRunning(true)
    setOutput([])
    const off = api.onDockerOutput(line => setOutput(prev => [...prev.slice(-200), ...line.split('\n').filter(Boolean)]))
    try {
      const res = await api.dockerStart()
      if (!res.ok) notify(res.error || 'Не удалось запустить сервис', 'error')
      else {
        await saveSettings({ wizardCompleted: true })
        const http = await api.httpCheck(settings?.serviceUrl)
        setResults(prev => ({ ...prev, http: http.data }))
        setStep(5)
      }
    } catch (err) { notify(String(err), 'error') }
    finally { off(); setRunning(false) }
  }

  const lines = [
    { n: 1, title: 'Приветствие' }, { n: 2, title: 'Проверка системы' },
    { n: 3, title: 'Папка проекта' }, { n: 4, title: 'Конфигурация' },
    { n: 5, title: 'Запуск' }, { n: 6, title: 'Готово' },
  ]

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <div className="page-head">
        <div className="eyebrow">Мастер первого запуска</div>
        <h2>{lines[step]?.title}</h2>
        <p>Настроим Remote Workspace за несколько шагов. Никаких терминалов и ручных команд.</p>
      </div>
      <div className="wizard-steps">{lines.map(l => <div key={l.n} className={`wizard-step ${l.n <= step ? 'done' : ''}`} />)}</div>

      {step === 0 && (
        <section className="card card-body" style={{ textAlign: 'center', padding: 44 }}>
          <div className="stat-icon" style={{ width: 64, height: 64, margin: '0 auto 20px' }}><ShieldCheck size={30} /></div>
          <h2 style={{ margin: '0 0 8px' }}>Remote Workspace</h2>
          <p className="muted" style={{ fontSize: 16 }}>Ваш собственный сервис удалённого рабочего стола</p>
          <p className="muted" style={{ maxWidth: 520, margin: '18px auto 26px' }}>
            Приложение поможет запустить сервис, управлять пользователями и подключаться к общему рабочему столу Windows из браузера.
          </p>
          <button className="btn primary" onClick={() => setStep(1)}>Начать настройку <ArrowRight /></button>
        </section>
      )}

      {step === 1 && (
        <section className="card card-body">
          <button className="btn small" disabled={running} onClick={() => void runChecks()}><RefreshCw /> Повторить проверку</button>
          <div style={{ marginTop: 14 }}>
            <Check title="Операционная система" ok={true} detail="Современная Windows (Electron Desktop App)" />
            <Check title="Docker Desktop" ok={results.docker?.installed} detail={results.docker?.installed ? results.docker.dockerVersion : 'Для работы Remote Workspace необходимо установить Docker Desktop'} />
            <Check title="Docker Engine" ok={results.docker?.engine} detail={results.docker?.installed ? (results.docker?.engine ? 'Доступен' : 'Docker установлен, но не запущен') : '—'} />
            <Check title="Docker Compose" ok={results.docker?.compose} detail={results.docker?.compose ? results.docker.composeVersion : 'Compose недоступен'} />
            <Check title="Файлы проекта" ok={results.project?.composeExists} detail={results.project?.composeExists ? 'docker-compose.yml найден' : results.project?.error || 'Проверьте папку проекта'} />
            <Check title="Порты" ok={!Object.values(results.ports || {}).some(Boolean)} detail={Object.entries(results.ports || {}).filter(([, v]) => v).map(([p]) => p).join(', ') || '80, 8000, 4822, 8081, 8082 свободны'} />
          </div>
          {!results.docker?.installed && <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => void api.openExternal('https://www.docker.com/products/docker-desktop/')}>Открыть официальный сайт Docker</button>
          </div>}
          <div className="row" style={{ marginTop: 22, justifyContent: 'flex-end' }}>
            <button className="btn primary" onClick={() => setStep(2)}>Продолжить <ArrowRight /></button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="card card-body">
          <p className="muted">По умолчанию используется папка проекта, в которой установлено приложение. Вы можете выбрать другую папку с docker-compose.yml.</p>
          <div className="row" style={{ margin: '16px 0' }}>
            <input className="input" value={settings?.projectPath || ''} readOnly />
            <button className="btn" onClick={() => void chooseFolder()}><FolderOpen /> Выбрать папку</button>
          </div>
          <Check title="docker-compose.yml" ok={results.project?.composeExists} detail={results.project?.error || 'Найден'} />
          <div className="row" style={{ marginTop: 22, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setStep(1)}>Назад</button>
            <button className="btn primary" onClick={() => setStep(3)}>Продолжить <ArrowRight /></button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="card card-body">
          <p className="muted">Проверим файл <span className="mono">.env</span>. Если секреты не заданы, приложение безопасно сгенерирует их локально и запишет файл.</p>
          <div style={{ margin: '16px 0' }}>
            <Check title=".env" ok={results.env?.exists} detail={results.env?.exists ? 'Файл найден' : 'Файл отсутствует'} />
            {results.env?.missing.map(k => <Check key={k} title={k} ok={false} detail={results.env?.secretsStatus[k] === 'placeholder' ? 'Значение-заглушка CHANGE_ME' : 'Не задан'} />)}
            {results.generated && <div className="notice ok">Созданы локально: {results.generated.join(', ')}. Значения не отображаются и не отправляются в интернет.</div>}
          </div>
          <div className="row wrap">
            {(!results.env?.exists || (results.env?.missing.length || 0) > 0) && <button className="btn primary" onClick={() => void generate()}><ShieldCheck /> Сгенерировать конфигурацию</button>}
            <button className="btn" onClick={() => void api.openProjectFolder()}><FolderOpen /> Открыть папку проекта</button>
          </div>
          <div className="row" style={{ marginTop: 22, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setStep(2)}>Назад</button>
            <button className="btn primary" onClick={() => setStep(4)}>Продолжить <ArrowRight /></button>
          </div>
        </section>
      )}

      {step === 4 && (
        <section className="card card-body">
          <p className="muted">Будет запущен существующий Docker Compose проект. Это может занять несколько минут при первой сборке.</p>
          {output.length > 0 && <div className="log-output" style={{ height: 220, marginTop: 14 }}>{output.join('')}</div>}
          <div className="row" style={{ marginTop: 22, justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setStep(3)}>Назад</button>
            <button className="btn primary" disabled={running} onClick={() => void start()}><Play /> Запустить Remote Workspace</button>
          </div>
        </section>
      )}

      {step === 5 && (
        <section className="card card-body" style={{ textAlign: 'center', padding: 44 }}>
          <div className="stat-icon green" style={{ width: 64, height: 64, margin: '0 auto 20px' }}><CheckCircle2 size={30} /></div>
          <h2 style={{ margin: '0 0 10px' }}>Remote Workspace успешно запущен</h2>
          <p className="muted">{results.http?.ok ? 'Сервис отвечает на запросы.' : 'Проверьте состояние сервиса на главной странице.'}</p>
          <div className="row wrap" style={{ justifyContent: 'center', marginTop: 24 }}>
            <button className="btn primary" onClick={() => { void api.openWorkspace('/app'); go('home') }}>Открыть приложение</button>
            <button className="btn" onClick={() => go('remote')}>Подключиться</button>
            <button className="btn" onClick={() => go('settings')}>Перейти в настройки</button>
          </div>
        </section>
      )}
    </div>
  )
}

function Check({ title, ok, detail }: { title: string; ok?: boolean; detail: string }) {
  return (
    <div className="check-line">
      {ok ? <CheckCircle2 size={16} color="var(--green)" /> : <AlertTriangle size={16} color="var(--amber)" />}
      <b>{title}</b><span className="spacer" /><span className="muted">{detail}</span>
    </div>
  )
}
