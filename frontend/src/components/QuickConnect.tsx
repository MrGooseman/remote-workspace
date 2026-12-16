import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MonitorSmartphone, PlugZap } from 'lucide-react'
import { connectionsApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import { Button, Input, Select } from '@/components/ui'
import { errorMessage } from '@/utils/format'
import type { Computer } from '@/types'

const IP_WITH_OPTIONAL_PORT = /^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?$/

/** AnyDesk-style connect-by-ID widget. Regular users resolve saved computers only. */
export default function QuickConnect({ computers, isAdmin }: { computers: Computer[]; isAdmin: boolean }) {
  const navigate = useNavigate()
  const { notify } = useToast()
  const [code, setCode] = useState('')
  const [showAdhoc, setShowAdhoc] = useState(false)
  const [protocol, setProtocol] = useState<'rdp' | 'vnc'>('rdp')
  const [port, setPort] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const query = code.trim()
    if (!query) return

    const byPublicId = computers.find(c => c.public_id === query)
    const byNumericId = /^\d+$/.test(query) ? computers.find(c => c.id === Number(query)) : undefined
    const byNameOrHost = computers.find(c =>
      c.name.toLowerCase() === query.toLowerCase() || c.host.toLowerCase() === query.toLowerCase())
    const target = byPublicId || byNumericId || byNameOrHost
    if (target) {
      navigate(`/desktop/${target.id}`)
      return
    }

    if (!isAdmin) {
      notify('Компьютер не найден среди назначенных вам. Проверьте ID или обратитесь к администратору.', 'error')
      return
    }

    const ipMatch = query.match(IP_WITH_OPTIONAL_PORT)
    if (!ipMatch) {
      notify('Компьютер не найден. Введите 9-значный ID, IP-адрес или название сохранённого ПК.', 'error')
      return
    }
    if (!showAdhoc) {
      setShowAdhoc(true)
      return
    }

    const [host, portText] = query.split(':')
    const parsedPort = port ? Number(port) : (portText ? Number(portText) : undefined)
    setBusy(true)
    try {
      const created = await connectionsApi.adhoc({
        host,
        port: parsedPort,
        protocol,
        username: protocol === 'rdp' ? (username || undefined) : undefined,
        password: password || undefined,
      })
      navigate(`/desktop/${created.computer_id}`)
    } catch (err) {
      notify(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-brand-100 bg-gradient-to-r from-brand-50 via-white to-emerald-50 p-5 shadow-soft">
      <form onSubmit={e => void submit(e)} className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-emerald-500 text-white shadow-soft">
            <MonitorSmartphone className="h-5 w-5" />
          </div>
          <div className="min-w-[200px] flex-1">
            <h2 className="text-sm font-bold text-ink-900">Быстрое подключение</h2>
            <p className="text-xs text-ink-500">Введите ID или адрес компьютера — как в AnyDesk. ID указан на карточке ПК.</p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={code}
            onChange={e => setCode(e.target.value)}
            placeholder="ID или адрес, например 100000001 или 26.22.193.89"
            aria-label="ID или адрес компьютера"
            className="input flex-1 font-mono text-sm"
            autoComplete="off"
          />
          <Button type="submit" loading={busy} className="shrink-0">
            <PlugZap className="mr-1.5 h-4 w-4" /> {showAdhoc ? 'Подключиться напрямую' : 'Подключиться'}
          </Button>
        </div>

        {showAdhoc && (
          <div className="grid gap-3 rounded-xl border border-ink-100 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Протокол" value={protocol} onChange={e => setProtocol(e.target.value as 'rdp' | 'vnc')}>
              <option value="rdp">RDP</option>
              <option value="vnc">VNC</option>
            </Select>
            <Input label="Порт (необязательно)" type="number" min={1} max={65535} value={port}
              onChange={e => setPort(e.target.value)} placeholder={protocol === 'rdp' ? '3389' : '5900'} />
            {protocol === 'rdp' && (
              <Input label="Имя пользователя Windows" value={username} onChange={e => setUsername(e.target.value)} placeholder="User" autoComplete="off" />
            )}
            <Input label={protocol === 'rdp' ? 'Пароль Windows' : 'Пароль VNC'} type="password" value={password}
              onChange={e => setPassword(e.target.value)} autoComplete="new-password" />
            <p className="text-xs leading-relaxed text-ink-500 sm:col-span-2 lg:col-span-4">
              Новый адрес: будет создано временное подключение, в общий список компьютеров оно не добавляется.
            </p>
          </div>
        )}
      </form>
    </section>
  )
}
