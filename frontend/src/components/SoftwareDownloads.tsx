import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, MonitorDown, ShieldCheck, Loader2, AlertTriangle, RefreshCw } from 'lucide-react'
import { Badge, LoadingState } from '@/components/ui'
import { downloadsApi, type SoftwareItem } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/utils/format'

function formatSize(size: number | null): string {
  if (size == null) return '—'
  return size >= 1024 * 1024
    ? `${(size / 1024 / 1024).toFixed(1)} МБ`
    : `${Math.round(size / 1024)} КБ`
}

export default function SoftwareDownloads() {
  const { notify } = useToast()
  const [items, setItems] = useState<SoftwareItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    downloadsApi.list()
      .then(data => { setItems(data); setError(null) })
      .catch(err => { setError(errorMessage(err)); notify(errorMessage(err), 'error') })
  }, [notify])

  useEffect(() => { load() }, [load])

  const download = async (item: SoftwareItem) => {
    setBusy(item.key)
    try {
      await downloadsApi.download(item.key, item.filename)
      notify(`Загрузка «${item.title}» началась`, 'success')
    } catch (err) {
      notify(errorMessage(err), 'error')
    } finally {
      setBusy(null)
    }
  }

  if (error && !items) {
    return (
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex items-center gap-2 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Не удалось загрузить список установщиков: {error}</span>
        </div>
        <button type="button" onClick={load}
          className="inline-flex items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50">
          <RefreshCw className="h-3.5 w-3.5" /> Повторить
        </button>
      </div>
    )
  }
  if (!items) return <LoadingState />

  const vnc = items.filter(i => i.kind === 'vnc')
  const vpn = items.filter(i => i.kind === 'radminvpn')

  const renderItem = (item: SoftwareItem) => (
    <div key={item.key} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-ink-900">{item.title}</p>
          <Badge tone={item.available ? 'green' : 'red'}>{item.available ? `${formatSize(item.size)}` : 'Нет на сервере'}</Badge>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">{item.description}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-ink-400">
          <span className="font-mono">{item.filename}</span>
          {item.sha256 && <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> SHA-256 проверен</span>}
          <a href={item.official_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-600 hover:underline">
            Официальный сайт <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
      <button
        type="button"
        disabled={!item.available || busy === item.key}
        onClick={() => void download(item)}
        className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50">
        {busy === item.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Скачать
      </button>
    </div>
  )

  return (
    <div className="space-y-6">
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><MonitorDown className="h-4 w-4" /></div>
          <div>
            <h2 className="text-sm font-bold text-ink-900">TightVNC — VNC-сервер для Windows</h2>
            <p className="text-[11px] text-ink-400">Устанавливается на ПК, к которому подключаются в режиме тени (5900)</p>
          </div>
        </div>
        <div className="divide-y divide-ink-100">{vnc.map(renderItem)}</div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><ShieldCheck className="h-4 w-4" /></div>
          <div>
            <h2 className="text-sm font-bold text-ink-900">Radmin VPN — виртуальная сеть</h2>
            <p className="text-[11px] text-ink-400">Объединяет сервер и удалённые ПК в одну сеть 26.x.x.x</p>
          </div>
        </div>
        <div className="divide-y divide-ink-100">{vpn.map(renderItem)}</div>
      </section>
    </div>
  )
}
