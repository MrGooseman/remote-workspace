import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, LockKeyhole, UserRound, ArrowRight, ShieldCheck, Monitor, Users } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { Button, Logo } from '@/components/ui'
import { APP_NAME, APP_TAGLINE } from '@/config'
import { errorMessage } from '@/utils/format'

export default function LoginPage() {
  const { user, loading, login } = useAuth()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!loading && user) return <Navigate to="/app" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(username.trim(), password)
      notify('Добро пожаловать!', 'success')
      navigate('/app', { replace: true })
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg)
      notify(msg, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-screen">
      <div className="relative flex w-full flex-col justify-center px-6 py-10 sm:px-12 lg:w-[54%] lg:px-20">
        <div className="mx-auto w-full max-w-[400px]">
          <div className="animate-fade-in">
            <Logo />
            <h1 className="mt-10 text-[32px] font-extrabold leading-tight tracking-tight text-ink-900">Вход в {APP_NAME}</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-500">{APP_TAGLINE}</p>
          </div>

          <form onSubmit={submit} className="mt-8 animate-fade-in space-y-5">
            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</div>}
            <label className="block">
              <span className="label">Логин</span>
              <span className="relative block">
                <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input className="input pl-10" value={username} onChange={e => setUsername(e.target.value)}
                  placeholder="Введите логин" autoComplete="username" required disabled={busy} />
              </span>
            </label>
            <label className="block">
              <span className="label">Пароль</span>
              <span className="relative block">
                <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input className="input pl-10 pr-11" type={showPassword ? 'text' : 'password'} value={password}
                  onChange={e => setPassword(e.target.value)} placeholder="Введите пароль"
                  autoComplete="current-password" required disabled={busy} />
                <button type="button" onClick={() => setShowPassword(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 hover:text-ink-700" aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}>
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>
            <Button type="submit" className="w-full py-3" loading={busy}>
              Войти <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <p className="mt-8 flex items-center gap-2 text-xs text-ink-400">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            Пароли хешируются на сервере. Сессии защищены.
          </p>
        </div>
      </div>

      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-brand-900 lg:block lg:w-[46%]">
        <div className="absolute inset-0 bg-grid opacity-40" />
        <div className="absolute -left-24 top-1/3 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-brand-300/20 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between p-14 text-white">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.2em] text-white/70">
            <span className="h-px w-8 bg-white/50" /> Shared desktop
          </div>
          <div>
            <h2 className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">
              Один экран.<br />Несколько человек.<br />Полный контроль.
            </h2>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/75">
              Подключайтесь к общему рабочему столу Windows напрямую из браузера — без установки приложений и платных подписок.
            </p>
            <div className="mt-10 grid grid-cols-2 gap-3">
              {[
                { icon: Monitor, title: 'Рабочий стол в браузере', text: 'Передача экрана через Guacamole + VNC' },
                { icon: Users, title: 'Одновременный доступ', text: 'Режим просмотра и управления' },
              ].map((f, i) => <div key={i} className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
                <f.icon className="h-5 w-5 text-white/90" />
                <p className="mt-3 text-sm font-semibold">{f.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-white/65">{f.text}</p>
              </div>)}
            </div>
          </div>
          <p className="text-xs text-white/50">© 2026 {APP_NAME} · Open source</p>
        </div>
      </div>
    </div>
  )
}
