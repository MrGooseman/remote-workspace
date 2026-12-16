import { useEffect, useState } from 'react'
import { Clock3, RefreshCw, Monitor } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import { Badge, Button, EmptyState, LoadingState } from '@/components/ui'
import { connectionsApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import type { ConnectionLogEntry } from '@/types'
import { errorMessage, formatDate, formatDuration, statusLabel } from '@/utils/format'

export default function HistoryPage() {
  const { notify } = useToast()
  const [items, setItems] = useState<ConnectionLogEntry[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    try { setItems((await connectionsApi.history({ limit: 100, only_mine: true })).items) }
    catch (err) { notify(errorMessage(err), 'error') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Личный кабинет" title="История подключений" description="Все ваши сессии удалённого рабочего стола."
        actions={<Button variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Обновить</Button>} />

      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon={<Clock3 className="h-6 w-6" />} title="История пуста" description="Ваши подключения к рабочему столу появятся здесь." />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-ink-100 bg-ink-50/60 text-[11px] font-bold uppercase tracking-wide text-ink-500">
                <tr><th className="px-5 py-3">Компьютер</th><th className="px-4 py-3">Начало</th><th className="px-4 py-3">Окончание</th><th className="px-4 py-3">Длительность</th><th className="px-4 py-3">Режим</th><th className="px-4 py-3">Статус</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {items.map(h => <tr key={h.id} className="hover:bg-ink-50/50">
                  <td className="px-5 py-3.5 font-semibold text-ink-800"><span className="flex items-center gap-2"><Monitor className="h-4 w-4 text-ink-400" />{h.computer_name || '—'}</span></td>
                  <td className="px-4 py-3.5 text-xs text-ink-500">{formatDate(h.connected_at)}</td>
                  <td className="px-4 py-3.5 text-xs text-ink-500">{formatDate(h.disconnected_at)}</td>
                  <td className="px-4 py-3.5 font-mono text-xs text-ink-700">{formatDuration(h.duration_seconds)}</td>
                  <td className="px-4 py-3.5 text-ink-600">{h.can_control ? 'Управление' : 'Просмотр'}</td>
                  <td className="px-4 py-3.5"><Badge tone={h.status === 'active' ? 'green' : h.status === 'error' ? 'red' : 'neutral'}>{statusLabel[h.status] || h.status}</Badge></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
