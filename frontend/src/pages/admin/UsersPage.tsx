import { useEffect, useMemo, useState } from 'react'
import { Search, Plus, ShieldCheck, Ban, CheckCircle2, KeyRound, LogOut, Trash2, MoreHorizontal, Clock3 } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, Input, LoadingState, Modal, Select, Switch } from '@/components/ui'
import { usersApi, computersApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import type { User } from '@/types'
import { errorMessage, formatDate } from '@/utils/format'

interface FormState { username: string; password: string; role: string; can_control_remote: boolean }

const emptyForm: FormState = { username: '', password: '', role: 'user', can_control_remote: true }

function generatePassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const random = Array.from(bytes, b => alphabet[b % alphabet.length]).join('')
  return `${random}Aa1!`
}

export default function UsersPage() {
  const { notify } = useToast()
  const [users, setUsers] = useState<User[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const [form, setForm] = useState<FormState | null>(null)
  const [editing, setEditing] = useState<User | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<{ title: string; message: string; action: () => Promise<void> } | null>(null)
  const [passwordFor, setPasswordFor] = useState<User | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [historyFor, setHistoryFor] = useState<User | null>(null)
  const [history, setHistory] = useState<{ id: number; action: string; created_at: string | null; details: string | null }[]>([])
  const [openMenu, setOpenMenu] = useState<number | null>(null)
  const [assignIds, setAssignIds] = useState<number[]>([])
  const [allComputers, setAllComputers] = useState<{ id: number; name: string }[]>([])

  const load = async () => {
    setLoading(true)
    try {
      const r = await usersApi.list({ q: q || undefined, role: role || undefined, limit: 200 })
      setUsers(r.items); setTotal(r.total)
    } catch (err) { notify(errorMessage(err), 'error') }
    finally { setLoading(false) }
  }

  useEffect(() => { void load() }, [q, role]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    computersApi.list().then(all => setAllComputers(all.map(c => ({ id: c.id, name: c.name })))).catch(() => { /* assignments can still be saved later */ })
  }, [])

  const filtered = useMemo(() => users, [users])

  const openEdit = async (u: User) => {
    setEditing(u)
    setForm({ username: u.username, password: '', role: u.role, can_control_remote: u.can_control_remote })
    setOpenMenu(null)
    try {
      const mine = await usersApi.getComputers(u.id)
      setAssignIds(mine.computer_ids)
    } catch (err) { notify(errorMessage(err), 'error') }
  }

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyForm })
    setAssignIds([])
    setOpenMenu(null)
  }

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      let userId = editing?.id
      if (editing) {
        await usersApi.update(editing.id, { username: form.username, role: form.role, can_control_remote: form.can_control_remote })
      } else {
        const created = await usersApi.create({ ...form, is_active: true })
        userId = created.id
      }
      if (userId !== undefined) await usersApi.setComputers(userId, assignIds)
      notify(editing ? 'Пользователь обновлён' : 'Пользователь создан', 'success')
      setForm(null); setEditing(null); setAssignIds([])
      await load()
    } catch (err) { notify(errorMessage(err), 'error') }
    finally { setSaving(false) }
  }

  const runAction = async (action: () => Promise<void>, message: string) => {
    try { await action(); notify(message, 'success'); setOpenMenu(null); await load() }
    catch (err) { notify(errorMessage(err), 'error') }
  }

  const openPassword = async (u: User) => {
    setPasswordFor(u); setNewPassword(''); setShowNewPassword(false); setOpenMenu(null)
  }

  const submitPassword = async () => {
    if (!passwordFor) return
    setSaving(true)
    try {
      await usersApi.resetPassword(passwordFor.id, newPassword)
      notify('Пароль изменён. Сессии пользователя завершены.', 'success')
      setPasswordFor(null); setNewPassword(''); setShowNewPassword(false)
    } catch (err) { notify(errorMessage(err), 'error') }
    finally { setSaving(false) }
  }

  const showHistory = async (u: User) => {
    setOpenMenu(null)
    try {
      const r = await usersApi.history(u.id)
      setHistory(r.items); setHistoryFor(u)
    } catch (err) { notify(errorMessage(err), 'error') }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Административная панель" title="Пользователи"
        description={`Всего пользователей: ${total}. Управляйте доступом и правами.`}
        actions={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Создать пользователя</Button>} />

      <div className="card p-4">
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input className="input pl-10" placeholder="Поиск по логину…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <Select value={role} onChange={e => setRole(e.target.value)} className="w-44">
            <option value="">Все роли</option><option value="admin">Администраторы</option><option value="user">Пользователи</option>
          </Select>
        </div>
      </div>

      {loading ? <LoadingState /> : filtered.length === 0 ? (
        <EmptyState icon={<Search className="h-6 w-6" />} title="Пользователи не найдены" description="Измените фильтры или создайте нового пользователя."
          action={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Создать</Button>} />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-ink-100 bg-ink-50/60 text-[11px] font-bold uppercase tracking-wide text-ink-500">
                <tr><th className="px-5 py-3">Пользователь</th><th className="px-4 py-3">Роль</th><th className="px-4 py-3">Статус</th><th className="px-4 py-3">Управление столом</th><th className="px-4 py-3">Создан</th><th className="px-4 py-3 text-right">Действия</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {filtered.map(u => <tr key={u.id} className="hover:bg-ink-50/50">
                  <td className="px-5 py-3.5"><div className="flex items-center gap-3"><Avatar name={u.username} /><div><p className="font-semibold text-ink-800">{u.username}</p><p className="text-[11px] text-ink-400">ID {u.id}</p></div></div></td>
                  <td className="px-4 py-3.5"><Badge tone={u.role === 'admin' ? 'violet' : 'blue'}>{u.role === 'admin' ? <ShieldCheck className="h-3 w-3" /> : null}{u.role === 'admin' ? 'Администратор' : 'Пользователь'}</Badge></td>
                  <td className="px-4 py-3.5"><Badge tone={u.is_active ? 'green' : 'red'}>{u.is_active ? 'Активен' : 'Заблокирован'}</Badge></td>
                  <td className="px-4 py-3.5 text-ink-600">{u.can_control_remote ? 'Разрешено' : 'Только просмотр'}</td>
                  <td className="px-4 py-3.5 text-xs text-ink-500">{formatDate(u.created_at)}</td>
                  <td className="relative px-4 py-3.5 text-right">
                    <button className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" onClick={() => setOpenMenu(openMenu === u.id ? null : u.id)}><MoreHorizontal className="h-4 w-4" /></button>
                    {openMenu === u.id && <div className="absolute right-4 top-12 z-20 w-52 animate-scale-in rounded-xl border border-ink-100 bg-white p-1.5 text-left shadow-pop">
                      <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-700 hover:bg-ink-50" onClick={() => void openEdit(u)}>Изменить</button>
                      <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-700 hover:bg-ink-50" onClick={() => void openPassword(u)}><KeyRound className="h-3.5 w-3.5" /> Сменить пароль</button>
                      <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-700 hover:bg-ink-50" onClick={() => void showHistory(u)}><Clock3 className="h-3.5 w-3.5" /> История входов</button>
                      <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-700 hover:bg-ink-50" onClick={() => void runAction(() => usersApi.resetSessions(u.id).then(() => {}), 'Сессии завершены')}><LogOut className="h-3.5 w-3.5" /> Завершить сессии</button>
                      <div className="my-1 h-px bg-ink-100" />
                      {u.is_active ? (
                        <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-amber-700 hover:bg-amber-50" onClick={() => setConfirm({ title: 'Заблокировать пользователя?', message: `Пользователь ${u.username} будет заблокирован, все его сессии завершатся.`, action: () => usersApi.block(u.id).then(() => {}) })}><Ban className="h-3.5 w-3.5" /> Заблокировать</button>
                      ) : (
                        <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50" onClick={() => void runAction(() => usersApi.unblock(u.id).then(() => {}), 'Пользователь разблокирован')}><CheckCircle2 className="h-3.5 w-3.5" /> Разблокировать</button>
                      )}
                      <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50" onClick={() => setConfirm({ title: 'Удалить пользователя?', message: `Пользователь ${u.username} будет удалён без возможности восстановления.`, action: () => usersApi.remove(u.id) })}><Trash2 className="h-3.5 w-3.5" /> Удалить</button>
                    </div>}
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / edit */}
      <Modal open={!!form} onClose={() => setForm(null)} title={editing ? 'Редактирование пользователя' : 'Новый пользователь'}
        description={editing ? 'Измените данные и права доступа.' : 'Создайте учётную запись для доступа к рабочему столу.'}
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Отмена</Button><Button loading={saving} onClick={() => void save()}>{editing ? 'Сохранить' : 'Создать'}</Button></>}>
        {form && <div className="space-y-4">
          <Input label="Логин" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} placeholder="Например, operator" disabled={!!editing} />
          {!editing && <Input label="Пароль" type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} hint="Минимум 8 символов" />}
          <Select label="Роль" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
            <option value="user">Пользователь</option><option value="admin">Администратор</option>
          </Select>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-ink-100 p-3.5">
            <span><span className="block text-sm font-semibold text-ink-800">Управление рабочим столом</span><span className="mt-0.5 block text-xs text-ink-500">Если выключено — только просмотр экрана</span></span>
            <Switch checked={form.can_control_remote} label="Управление рабочим столом"
              onCheckedChange={enabled => setForm({ ...form, can_control_remote: enabled })} />
          </label>

          <section className="rounded-xl border border-ink-100 p-3.5">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-ink-800">Доступ к компьютерам</h3>
              <p className="mt-1 text-xs text-ink-500">{editing ? `${form.username} увидит только отмеченные ПК.` : 'Назначить доступные ПК новому пользователю.'}</p>
            </div>
            {form.role === 'admin' && <p className="mb-3 rounded-lg bg-ink-50 p-2.5 text-xs text-ink-500">Администратор видит и может открыть все компьютеры; явные назначения не ограничивают admin.</p>}
            <div className="scroll-thin max-h-56 space-y-2 overflow-y-auto">
              {allComputers.length === 0 && <p className="text-sm text-ink-400">Компьютеры не настроены.</p>}
              {allComputers.map(c => {
                const assigned = assignIds.includes(c.id)
                const toggle = () => setAssignIds(prev => assigned ? prev.filter(id => id !== c.id) : [...prev, c.id])
                return (
                  <div key={c.id} onClick={toggle} className="flex cursor-pointer items-center gap-3 rounded-lg border border-ink-100 p-2.5 hover:bg-ink-50">
                    <Switch checked={assigned} label={c.name} onCheckedChange={() => toggle()} />
                    <span className="text-sm font-medium text-ink-800">{c.name}</span>
                  </div>
                )
              })}
            </div>
          </section>
        </div>}
      </Modal>

      {/* Password reset. Existing passwords are one-way hashes and cannot be revealed. */}
      <Modal open={!!passwordFor} onClose={() => { setPasswordFor(null); setNewPassword(''); setShowNewPassword(false) }} title="Смена пароля" description={`Новый пароль для ${passwordFor?.username || ''}. Текущие сессии будут завершены.`}
        footer={<><Button variant="secondary" onClick={() => setPasswordFor(null)}>Отмена</Button><Button loading={saving} onClick={() => void submitPassword()} disabled={newPassword.length < 8}>Изменить пароль</Button></>}>
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="admin-new-user-password">Новый пароль</label>
            <div className="relative">
              <input id="admin-new-user-password" className="input pr-24" type={showNewPassword ? 'text' : 'password'} value={newPassword} onChange={e => setNewPassword(e.target.value)} minLength={8} autoComplete="new-password" />
              <button type="button" onClick={() => setShowNewPassword(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-brand-600">{showNewPassword ? 'Скрыть' : 'Показать'}</button>
            </div>
            <p className="mt-1.5 text-xs text-ink-400">Минимум 8 символов. Показывается только новый пароль, введённый или сгенерированный здесь.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => { setNewPassword(generatePassword()); setShowNewPassword(true) }}><KeyRound className="h-3.5 w-3.5" /> Сгенерировать</Button>
            <Button type="button" variant="secondary" size="sm" disabled={!newPassword} onClick={() => { void navigator.clipboard?.writeText(newPassword) }}>Копировать новый</Button>
          </div>
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
            Старый пароль посмотреть нельзя: в базе хранится только <strong>Argon2id-хеш</strong>, а не исходный пароль. Если пользователь забыл пароль, администратор может задать или сгенерировать новый.
          </p>
        </div>
      </Modal>

      {/* History */}
      <Modal open={!!historyFor} onClose={() => setHistoryFor(null)} title="История входов" description={historyFor?.username} size="lg">
        {history.length === 0 ? <EmptyState icon={<Clock3 className="h-5 w-5" />} title="Событий нет" /> : <div className="max-h-[50vh] space-y-2 overflow-y-auto scroll-thin">
          {history.map(h => <div key={h.id} className="flex items-center justify-between rounded-xl border border-ink-100 p-3">
            <span className="font-mono text-xs font-semibold text-ink-800">{h.action}</span>
            <span className="text-xs text-ink-400">{formatDate(h.created_at)}</span>
          </div>)}
        </div>}
      </Modal>

      <ConfirmDialog open={!!confirm} title={confirm?.title || ''} message={confirm?.message || ''}
        onClose={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c) void runAction(c.action, 'Готово') }} />
    </div>
  )
}
