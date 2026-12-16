import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { Loader2, X } from 'lucide-react'
import { APP_NAME } from '@/config'
import { initials } from '@/utils/format'

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} />
}

export function LoadingState({ text = 'Загрузка…' }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-ink-500">
      <Spinner className="h-7 w-7 text-brand-600" />
      <p className="text-sm font-medium">{text}</p>
    </div>
  )
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white/60 px-6 py-14 text-center">
      {icon && <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600">{icon}</div>}
      <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-ink-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'green' | 'red' | 'amber' | 'blue' | 'violet'; children: ReactNode }) {
  const tones = {
    neutral: 'bg-ink-100 text-ink-600',
    green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    red: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
    amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
    blue: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
    violet: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
  }
  return <span className={`badge ${tones[tone]}`}>{children}</span>
}

export function StatusDot({ status }: { status?: string }) {
  const colors: Record<string, string> = {
    online: 'bg-emerald-500', active: 'bg-emerald-500',
    offline: 'bg-ink-300', disconnected: 'bg-ink-300', terminated: 'bg-ink-300',
    connecting: 'bg-amber-500', unknown: 'bg-amber-400',
    error: 'bg-rose-500',
  }
  return <span className={`relative flex h-2.5 w-2.5 shrink-0`}>
    {['online', 'active'].includes(status || '') && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />}
    <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${colors[status || 'unknown'] || 'bg-ink-300'}`} />
  </span>
}

export function Button({ variant = 'primary', size = 'md', loading, className = '', children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; size?: 'sm' | 'md'; loading?: boolean }) {
  const map = { primary: 'btn-primary', secondary: 'btn-secondary', danger: 'btn-danger', ghost: 'btn-ghost' }
  const sizes = { sm: 'px-3 py-1.5 text-xs', md: '' }
  return (
    <button className={`${map[variant]} ${sizes[size]} ${className}`} disabled={disabled || loading} {...props}>
      {loading && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  )
}

export function Switch({ checked, onCheckedChange, disabled, label, className = '' }: {
  checked: boolean
  onCheckedChange: (value: boolean) => void
  disabled?: boolean
  label?: string
  className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={e => { e.stopPropagation(); onCheckedChange(!checked) }}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${checked ? 'bg-brand-600' : 'bg-ink-200'} ${className}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ${checked ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  )
}

export function Input({ label, hint, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      <input className={`input ${className}`} {...props} />
      {hint && <span className="mt-1.5 block text-xs text-ink-400">{hint}</span>}
    </label>
  )
}

export function Select({ label, className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      <select className={`input ${className}`} {...props}>{children}</select>
    </label>
  )
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: string; description?: string; children?: ReactNode; footer?: ReactNode; size?: 'md' | 'lg'
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4">
      <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className={`relative z-10 my-auto flex max-h-[calc(100vh-2rem)] w-full flex-col ${size === 'lg' ? 'max-w-2xl' : 'max-w-md'} animate-scale-in overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-pop`}>
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ink-100 bg-white p-5">
          <div>
            <h2 className="text-base font-semibold text-ink-900">{title}</h2>
            {description && <p className="mt-1 text-sm text-ink-500">{description}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" aria-label="Закрыть"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-ink-100 bg-ink-50/50 p-4">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Подтвердить', danger = true, loading, onConfirm, onClose }: {
  open: boolean; title: string; message: string; confirmLabel?: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<>
      <Button variant="secondary" onClick={onClose}>Отмена</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
    </>}>
      <p className="text-sm leading-relaxed text-ink-600">{message}</p>
    </Modal>
  )
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-soft">
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" />
        </svg>
      </div>
      {!compact && <div className="leading-tight">
        <p className="text-sm font-extrabold tracking-tight text-ink-900">{APP_NAME}</p>
        <p className="text-[10px] font-medium uppercase tracking-widest text-ink-400">Remote access</p>
      </div>}
    </div>
  )
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'h-7 w-7 text-[10px]', md: 'h-9 w-9 text-xs', lg: 'h-12 w-12 text-sm' }
  const palettes = ['bg-brand-100 text-brand-700', 'bg-violet-100 text-violet-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-700']
  const idx = name.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % palettes.length
  return <span className={`flex shrink-0 items-center justify-center rounded-full font-bold ${sizes[size]} ${palettes[idx]}`}>{initials(name)}</span>
}
