import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { CheckCircle2, AlertCircle, Info, X, XCircle } from 'lucide-react'
import { post } from '@/services/api'

declare global {
  interface Window {
    desktopApi?: {
      notify?: (kind: string, message: string) => Promise<boolean>
      setFullscreen?: (value: boolean) => Promise<boolean>
    }
  }
}

export type ToastKind = 'success' | 'error' | 'info' | 'warning'
export interface Notice { id: number; kind: ToastKind; message: string; time: string; computer_id?: number | null }
interface ToastState {
  notify: (message: string, kind?: ToastKind, computer_id?: number | null) => void
  history: Notice[]
  clearHistory: () => void
}

const ToastContext = createContext<ToastState | null>(null)

const styles: Record<ToastKind, { bg: string; icon: typeof Info }> = {
  success: { bg: 'border-emerald-200 bg-emerald-50 text-emerald-900', icon: CheckCircle2 },
  error: { bg: 'border-rose-200 bg-rose-50 text-rose-900', icon: XCircle },
  info: { bg: 'border-brand-200 bg-brand-50 text-brand-900', icon: Info },
  warning: { bg: 'border-amber-200 bg-amber-50 text-amber-900', icon: AlertCircle },
}

const HISTORY_STORAGE_KEY = 'rw_notification_history'
const MAX_HISTORY = 200
const KINDS: ToastKind[] = ['success', 'error', 'info', 'warning']

function loadHistory(): Notice[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((n): n is Notice =>
      n && typeof n.message === 'string' && KINDS.includes(n.kind) && typeof n.id === 'number',
    ).slice(-MAX_HISTORY)
  } catch { return [] }
}

function saveHistory(notices: Notice[]) {
  try { window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(notices.slice(-MAX_HISTORY))) }
  catch { /* history still works for this session if storage is unavailable */ }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Notice[]>([])
  const [history, setHistory] = useState<Notice[]>(loadHistory)

  const notify = useCallback((message: string, kind: ToastKind = 'info', computer_id?: number | null) => {
    const id = Date.now() + Math.random()
    const text = String(message)
    const notice: Notice = {
      id,
      kind,
      message: text,
      time: new Date().toLocaleString('ru-RU'),
      computer_id: computer_id ?? null,
    }

    // Persist the same event in the server-side audit log. `computer_id`
    // connects it to one PC; global notifications remain unassigned.
    void post<{ ok: boolean }>('/api/notifications', {
      kind, message: text.slice(0, 4000), computer_id: computer_id ?? null,
    }).catch(() => { /* local notification history still works offline */ })

    // In Desktop App the shell keeps one shared notification history.
    // In a regular browser this bridge is absent and this provider records it.
    try {
      void Promise.resolve(window.desktopApi?.notify?.(kind, text)).catch(() => {})
    } catch { /* desktop bridge unavailable */ }

    setItems(prev => [...prev.slice(-4), notice])
    setHistory(prev => {
      const next = [...prev, notice].slice(-MAX_HISTORY)
      saveHistory(next)
      return next
    })
    setTimeout(() => setItems(prev => prev.filter(t => t.id !== id)), 5000)
  }, [])

  const clearHistory = useCallback(() => {
    setHistory([])
    try { window.localStorage.removeItem(HISTORY_STORAGE_KEY) } catch { /* noop */ }
  }, [])

  const value = useMemo(() => ({ notify, history, clearHistory }), [notify, history, clearHistory])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 top-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-2">
        {items.map(t => {
          const Icon = styles[t.kind].icon
          return (
            <div key={t.id} className={`pointer-events-auto flex animate-scale-in items-start gap-3 rounded-xl border p-3.5 shadow-pop ${styles[t.kind].bg}`}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1 text-sm font-medium leading-snug">{t.message}</p>
              <button onClick={() => setItems(prev => prev.filter(x => x.id !== t.id))} className="opacity-60 hover:opacity-100" aria-label="Закрыть">
                <X className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
