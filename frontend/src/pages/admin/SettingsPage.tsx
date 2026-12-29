import { useEffect, useState } from 'react'
import { Server, ShieldCheck, Info, Monitor } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import SoftwareDownloads from '@/components/SoftwareDownloads'
import { LoadingState } from '@/components/ui'
import { adminApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import type { AdminSettings } from '@/types'
import { errorMessage } from '@/utils/format'

export default function SettingsPage() {
  const { notify } = useToast()
  const [data, setData] = useState<AdminSettings | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    adminApi.settings().then(setData).catch(err => notify(errorMessage(err), 'error')).finally(() => setLoading(false))
  }, [notify])

  if (loading) return <LoadingState />

  const groups = data ? [
    {
      icon: Monitor, title: 'Рабочий стол', items: [
        { label: 'Протокол подключения', value: data.protocol.toUpperCase() },
        { label: 'Разрешение по умолчанию', value: `${data.default_width} × ${data.default_height}` },
        { label: 'DPI', value: String(data.default_dpi) },
        { label: 'WebSocket-путь Guacamole', value: data.guac_ws_path },
      ],
    },
    {
      icon: Server, title: 'Серверная инфраструктура', items: [
        { label: 'Название приложения', value: data.app_name },
        { label: 'guacd', value: `${data.guacd_host}:${data.guacd_port}` },
        { label: 'Окружение', value: data.environment },
      ],
    },
    {
      icon: ShieldCheck, title: 'Безопасность', items: [
        { label: 'Время жизни сессии', value: `${data.session_ttl_minutes} мин` },
        { label: 'Попыток входа до блокировки', value: String(data.max_failed_logins) },
        { label: 'Длительность блокировки', value: `${data.lockout_minutes} мин` },
        { label: 'Хеширование паролей', value: 'Argon2id' },
        { label: 'VNC-пароль в браузере', value: 'Не передаётся' },
      ],
    },
  ] : []

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Административная панель" title="Настройки сервиса"
        description="Параметры задаются в переменных окружения (.env) и требуют перезапуска контейнеров." />

      <div className="grid gap-6 lg:grid-cols-3">
        {groups.map(g => <section key={g.title} className="card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-4">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><g.icon className="h-4 w-4" /></div>
            <h2 className="text-sm font-bold text-ink-900">{g.title}</h2>
          </div>
          <div className="divide-y divide-ink-100">
            {g.items.map(i => <div key={i.label} className="flex items-center justify-between gap-4 px-5 py-3 text-xs">
              <span className="text-ink-500">{i.label}</span><span className="truncate font-mono font-medium text-ink-800">{i.value}</span>
            </div>)}
          </div>
        </section>)}
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-bold text-ink-900">Программы для пользователей</h2>
        <SoftwareDownloads />
      </div>

      <div className="flex gap-3 rounded-2xl border border-brand-100 bg-brand-50/70 p-4">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
        <p className="text-xs leading-relaxed text-brand-900/80">Секреты (SESSION_SECRET, VNC_SECRET_KEY, GUAC_TOKEN_KEY, GUAC_INTERNAL_TOKEN, ADMIN_PASSWORD) намеренно не отображаются в интерфейсе и не возвращаются API. Измените их в файле <code className="rounded bg-white/70 px-1 py-0.5 font-mono">.env</code> и перезапустите сервис.</p>
      </div>
    </div>
  )
}
