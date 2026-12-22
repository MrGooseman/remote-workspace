import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Monitor, Plus, Wifi, WifiOff, Pencil, Trash2, ShieldCheck, PlugZap,
  Settings2, MoreHorizontal,
} from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import { Badge, Button, ConfirmDialog, EmptyState, Input, LoadingState, Modal, Select, StatusDot, Switch } from '@/components/ui'
import { computersApi, type ComputerPayload } from '@/services/endpoints'
import { ApiError } from '@/services/api'
import { useToast } from '@/context/ToastContext'
import type { Computer } from '@/types'
import { errorMessage, formatDate } from '@/utils/format'
import { DEFAULT_SCREEN_PRESET, SCREEN_PRESETS, screenPresetName } from '@/utils/screenPresets'

type ComputerForm = ComputerPayload & {
  clear_vnc_password?: boolean
  rdp_username?: string
  rdp_domain?: string
  rdp_security?: string
  screen_preset?: string
  no_password?: boolean
  shadow_mode?: boolean
  perf_preset?: string
}

const blank: ComputerForm = {
  name: '', description: '', host: '', port: 5900, protocol: 'vnc', vnc_password: '', allow_control: true,
  rdp_username: '', rdp_domain: '', rdp_security: 'any',
  screen_preset: DEFAULT_SCREEN_PRESET,
  no_password: false,
  shadow_mode: false,
  perf_preset: 'balanced',
}

function toForm(c: Computer): ComputerForm {
  return {
    name: c.name, description: c.description || '', host: c.host, port: c.port,
    protocol: c.protocol, vnc_password: '', allow_control: c.allow_control,
    rdp_username: c.rdp_username || '', rdp_domain: c.rdp_domain || '',
    rdp_security: c.rdp_security || 'any',
    screen_preset: screenPresetName(c.screen_preset, c.screen_width, c.screen_height),
    no_password: !!c.no_password,
    shadow_mode: !!c.shadow_mode,
    perf_preset: c.perf_preset || 'balanced',
  }
}

export default function ComputersPage() {
  const { notify } = useToast()
  const navigate = useNavigate()
  const [items, setItems] = useState<Computer[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState<ComputerForm | null>(null)
  const [editing, setEditing] = useState<Computer | null>(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; message: string; action: () => Promise<void> } | null>(null)
  const [sessionPrompt, setSessionPrompt] = useState(false)
  const [menu, setMenu] = useState<number | null>(null)
  const [showSecret, setShowSecret] = useState(false)

  const load = async () => {
    setLoading(true)
    try { setItems(await computersApi.list()) }
    catch (err) { notify(errorMessage(err), 'error') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (force = false) => {
    if (!form) return
    setSaving(true)
    try {
      const { clear_vnc_password, rdp_username, rdp_domain, rdp_security, screen_preset, no_password, shadow_mode, perf_preset, ...rest } = form
      const preset = SCREEN_PRESETS[screen_preset || DEFAULT_SCREEN_PRESET] || SCREEN_PRESETS[DEFAULT_SCREEN_PRESET]
      const extra_settings = {
        ...(form.extra_settings || {}),
        ...(form.protocol === 'rdp'
          ? { rdp_username: rdp_username || '', rdp_domain: rdp_domain || '', rdp_security: rdp_security || 'any' }
          : {}),
        screen_preset: screen_preset || DEFAULT_SCREEN_PRESET,
        screen_width: preset.width,
        screen_height: preset.height,
        no_password: !!no_password,
        shadow_mode: !!shadow_mode,
        ...(form.protocol === 'rdp' ? {} : { perf_preset: perf_preset || 'balanced' }),
      }
      const payload = { ...rest, extra_settings, vnc_password: no_password ? undefined : form.vnc_password || undefined }
      if (editing) await computersApi.update(editing.id, { ...payload, clear_vnc_password, force })
      else await computersApi.create(payload)
      notify(editing ? 'Компьютер обновлён' : 'Компьютер добавлен', 'success', editing?.id ?? null)
      setForm(null); setEditing(null); await load()
    } catch (err) {
      // Active sessions on this computer: ask before terminating anything.
      // Cancelling the prompt leaves settings untouched.
      if (editing && !force && err instanceof ApiError && err.status === 409) {
        setSessionPrompt(true)
        return
      }
      notify(errorMessage(err), 'error', editing?.id ?? null)
    }
    finally { setSaving(false) }
  }

  const test = async (id: number) => {
    setTesting(id)
    try {
      const r = await computersApi.test(id)
      setItems(prev => prev.map(c => c.id === id ? { ...c, status: r.reachable ? 'online' : 'offline' } : c))
      notify(r.message, r.reachable ? 'success' : 'warning', id)
    } catch (err) { notify(errorMessage(err), 'error', id) }
    finally { setTesting(null) }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Административная панель" title="Компьютеры"
        description="Настройте удалённый ПК и параметры подключения VNC или RDP. Пароль хранится на сервере в зашифрованном виде."
        actions={<Button onClick={() => { setEditing(null); setForm({ ...blank }); setShowSecret(false) }}><Plus className="h-4 w-4" /> Добавить компьютер</Button>} />

      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon={<Monitor className="h-6 w-6" />} title="Компьютеры не добавлены"
          description="Добавьте компьютер с VNC (Windows 7/Home, Linux, macOS) или RDP (Windows 7 Pro / 10 / 11 Pro / Server)."
          action={<Button onClick={() => setForm({ ...blank })}><Plus className="h-4 w-4" /> Добавить компьютер</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map(c => <div key={c.id} className="card p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-soft"><Monitor className="h-5 w-5" /></div>
              <div className="relative">
                <button className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" onClick={() => setMenu(menu === c.id ? null : c.id)}><MoreHorizontal className="h-4 w-4" /></button>
                {menu === c.id && <div className="absolute right-0 top-9 z-20 w-44 animate-scale-in rounded-xl border border-ink-100 bg-white p-1.5 shadow-pop">
                  <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-700 hover:bg-ink-50" onClick={() => { setEditing(c); setForm(toForm(c)); setShowSecret(false); setMenu(null) }}><Pencil className="h-3.5 w-3.5" /> Редактировать</button>
                  <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-700 hover:bg-ink-50" onClick={() => { void test(c.id); setMenu(null) }}><PlugZap className="h-3.5 w-3.5" /> Проверить доступность</button>
                  <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50" onClick={() => { setMenu(null); setConfirm({ title: 'Удалить компьютер?', message: `Компьютер «${c.name}» будет удалён. История подключений сохранится.`, action: () => computersApi.remove(c.id) }) }}><Trash2 className="h-3.5 w-3.5" /> Удалить</button>
                </div>}
              </div>
            </div>
            <h3 className="mt-4 text-base font-bold text-ink-900">{c.name}</h3>
            <p className="mt-1 min-h-[2.5rem] text-xs leading-relaxed text-ink-500">{c.description || 'Описание не указано'}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Badge tone={c.status === 'online' ? 'green' : c.status === 'offline' ? 'neutral' : 'amber'}><StatusDot status={c.status} /> {c.status === 'online' ? 'В сети' : c.status === 'offline' ? 'Не в сети' : 'Не проверялся'}</Badge>
              <Badge>{c.protocol.toUpperCase()}</Badge>
              <Badge tone={c.allow_control ? 'blue' : 'amber'}>{c.allow_control ? 'Управление' : 'Просмотр'}</Badge>
              {c.shadow_mode && <Badge tone="green">Тень</Badge>}
            </div>
            <div className="mt-4 space-y-2 border-t border-ink-100 pt-4 text-xs">
              <div className="flex justify-between"><span className="text-ink-400">Адрес</span><span className="font-mono font-medium text-ink-700">{c.host}:{c.port}</span></div>
              {c.public_id && <div className="flex justify-between"><span className="text-ink-400">Быстрый ID</span><span className="font-mono font-bold text-brand-700">{c.public_id}</span></div>}
              <div className="flex justify-between"><span className="text-ink-400">Экран</span><span className="font-mono font-medium text-ink-700">{c.screen_width && c.screen_height ? `${c.screen_width}×${c.screen_height}` : 'по умолчанию'}</span></div>
              <div className="flex justify-between"><span className="text-ink-400">Пароль подключения</span><span className="font-medium text-ink-700">{c.has_vnc_password ? '•••••••• (сохранён)' : 'не задан'}</span></div>
              <div className="flex justify-between"><span className="text-ink-400">Добавлен</span><span className="text-ink-700">{formatDate(c.created_at)}</span></div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigate(`/desktop/${c.id}`)}><Monitor className="h-3.5 w-3.5" /> Подключиться</Button>
              <Button variant="secondary" size="sm" loading={testing === c.id} onClick={() => void test(c.id)}>
                {testing === c.id ? null : c.status === 'online' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                Проверить
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setEditing(c); setForm(toForm(c)); setShowSecret(false) }}><Settings2 className="h-3.5 w-3.5" /> Настроить</Button>
            </div>
          </div>)}
        </div>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={editing ? 'Настройки компьютера' : 'Новый компьютер'}
        description="Подключение выполняется через guacd по VNC или RDP. Секреты не передаются в браузер."
        size="lg"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Отмена</Button><Button loading={saving} onClick={() => void save()}>Сохранить</Button></>}>
        {form && <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Название" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Office PC" className="sm:col-span-2" />
          <Input label="Описание" value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Рабочий стол Windows" className="sm:col-span-2" />
          <Input label="Хост / IP" value={form.host} onChange={e => setForm({ ...form, host: e.target.value })} placeholder="192.168.10.20" />
          <Input label={form.protocol === 'rdp' ? 'Порт RDP' : 'Порт VNC'} type="number" min={1} max={65535} value={form.port} onChange={e => setForm({ ...form, port: Number(e.target.value) })} />
          <Select label="Протокол" value={form.protocol} onChange={e => {
              const protocol = e.target.value
              setForm({ ...form, protocol, port: protocol === 'rdp' ? 3389 : 5900, shadow_mode: protocol === 'rdp' ? false : form.shadow_mode })
            }}>
              <option value="vnc">VNC (Windows 7, Linux, macOS)</option>
              <option value="rdp">RDP (Windows 7 Pro / 10 / 11 Pro / Server)</option>
            </Select>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-ink-100 p-3.5 sm:col-span-2">
            <span>
              <span className="block text-sm font-semibold text-ink-800">Режим тени</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">
                Владелец ПК остаётся на своём рабочем столе и видит действия удалённых пользователей.
                Включает протокол VNC (зеркалирование консоли) — на ПК должен быть установлен VNC-сервер (например, TightVNC), порт 5900.
              </span>
            </span>
            <Switch checked={!!form.shadow_mode} label="Режим тени"
              onCheckedChange={enabled => setForm({ ...form, shadow_mode: enabled, ...(enabled ? { protocol: 'vnc' as const, port: 5900 } : {}) })} />
          </label>
          {form.protocol === 'rdp' && <>
            <Input label="Имя пользователя Windows" value={form.rdp_username || ''} onChange={e => setForm({ ...form, rdp_username: e.target.value })} placeholder="Administrator" />
            <Input label="Домен (необязательно)" value={form.rdp_domain || ''} onChange={e => setForm({ ...form, rdp_domain: e.target.value })} placeholder="OFFICE" />
            <Select label="Безопасность RDP" value={form.rdp_security || 'any'} onChange={e => setForm({ ...form, rdp_security: e.target.value })}>
              <option value="any">Любая (рекомендуется при NLA)</option>
              <option value="tls">TLS</option>
              <option value="nla">NLA</option>
              <option value="rdp">RDP security (устарело)</option>
            </Select>
          </>}
          <Select label="Разрешение экрана" value={form.screen_preset || DEFAULT_SCREEN_PRESET} onChange={e => setForm({ ...form, screen_preset: e.target.value })}>
            {Object.entries(SCREEN_PRESETS).map(([key, p]) => <option key={key} value={key}>{p.label}</option>)}
          </Select>
          {form.protocol !== 'rdp' && (
            <Select label="Качество VNC-экрана" value={form.perf_preset || 'balanced'} onChange={e => setForm({ ...form, perf_preset: e.target.value })}>
              <option value="balanced">Баланс (16 бит, Tight)</option>
              <option value="quality">Качество (24 бита, без потерь)</option>
              <option value="speed">Скорость (8 бит, Tight)</option>
            </Select>
          )}
          <div>
            <span className="label">Права управления</span>
            <Select value={form.allow_control ? 'control' : 'view'} onChange={e => setForm({ ...form, allow_control: e.target.value === 'control' })}>
              <option value="control">Разрешить управление</option><option value="view">Только просмотр</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-3 flex cursor-pointer items-center justify-between rounded-xl border border-ink-100 p-3.5">
              <span>
                <span className="block text-sm font-semibold text-ink-800">Подключение без пароля</span>
                <span className="mt-0.5 block text-xs text-ink-500">Не использовать пароль {form.protocol === 'rdp' ? 'учётной записи Windows' : 'VNC'}; старый сохранённый пароль будет удалён.</span>
              </span>
              <Switch checked={!!form.no_password} label="Подключение без пароля"
                onCheckedChange={enabled => setForm({ ...form, no_password: enabled, vnc_password: '', clear_vnc_password: enabled || form.clear_vnc_password })} />
            </label>
            {!form.no_password && <>
              <span className="label">Пароль {form.protocol === 'rdp' ? 'учётной записи Windows' : 'VNC'} {editing && '(оставьте пустым, чтобы не менять)'}</span>
              <div className="relative">
                <input className="input pr-24" type={showSecret ? 'text' : 'password'} value={form.vnc_password || ''} onChange={e => setForm({ ...form, vnc_password: e.target.value })} placeholder={form.protocol === 'rdp' ? 'Пароль пользователя Windows' : 'Пароль VNC-сервера'} autoComplete="new-password" />
                <button type="button" onClick={() => setShowSecret(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-brand-600">{showSecret ? 'Скрыть' : 'Показать'}</button>
              </div>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-400"><ShieldCheck className="h-3.5 w-3.5" /> Шифруется на сервере и никогда не возвращается в браузер.</p>
            </>}
            {form.no_password && <p className="text-xs leading-relaxed text-amber-700">Сам Windows/VNC должен разрешать вход без пароля. Для RDP `nla` Windows должен принимать NLA без credentials; обычный no-password login может требовать `rdp` / `tls` + отключение NLA на самом ПК.</p>}
          </div>
          {editing && <label className="flex cursor-pointer items-center gap-3 text-sm text-ink-600 sm:col-span-2">
            <Switch checked={!!form.clear_vnc_password} label="Очистить сохранённый пароль VNC"
              onCheckedChange={enabled => setForm({ ...form, clear_vnc_password: enabled })} />
            Очистить сохранённый пароль VNC
          </label>}
        </div>}
      </Modal>

      <ConfirmDialog open={sessionPrompt} title="Есть активные подключения"
        message="К этому компьютеру сейчас подключены пользователи. Прекратить сеансы и сохранить настройки? Если нет — изменения не будут применены, сеансы продолжат работу."
        confirmLabel="Прекратить и сохранить" danger loading={saving}
        onClose={() => setSessionPrompt(false)}
        onConfirm={() => { setSessionPrompt(false); void save(true) }} />

      <ConfirmDialog open={!!confirm} title={confirm?.title || ''} message={confirm?.message || ''}
        onClose={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c) void c.action().then(() => { notify('Готово', 'success'); void load() }).catch(err => notify(errorMessage(err), 'error')) }} />
    </div>
  )
}
