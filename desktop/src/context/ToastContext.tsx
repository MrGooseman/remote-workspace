import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../services/ipc'

export type NoticeKind = 'info' | 'success' | 'error' | 'warning'
export interface Notice { id: number; kind: NoticeKind; message: string; time: string }

interface ToastState {
  notify: (message: string, kind?: NoticeKind) => void
  history: Notice[]
  clearHistory: () => void
}

const ToastContext = createContext<ToastState | null>(null)
const STORAGE_KEY = 'rw_notification_history'
const MAX_HISTORY = 200

function loadHistory(): Notice[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.slice(-MAX_HISTORY) : []
  } catch { return [] }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<Notice[]>(loadHistory)

  const push = useCallback((message: string, kind: NoticeKind = 'info', persist = true) => {
    const text = String(message)
    const notice: Notice = {
      id: Date.now() + Math.random(),
      kind,
      message: text,
      time: new Date().toLocaleString('ru-RU'),
    }
    if (persist) {
      try {
        void api.recordNotification(kind, text.slice(0, 4000)).catch(() => { /* local history still works */ })
      } catch { /* desktop bridge unavailable */ }
    }
    setHistory(prev => {
      const next = [...prev, notice].slice(-MAX_HISTORY)
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch { /* history still works for this session */ }
      return next
    })
  }, [])

  const clearHistory = useCallback(() => {
    setHistory([])
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* noop */ }
  }, [])

  useEffect(() => {
    const off = api.onHostNotification(({ kind, message }) => {
      push(message, (['info', 'success', 'error', 'warning'].includes(kind) ? kind : 'info') as NoticeKind, false)
    })
    return typeof off === 'function' ? off : undefined
  }, [push])

  const value = useMemo(() => ({ notify: push, history, clearHistory }), [push, history, clearHistory])

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
