export function initials(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

export function formatDuration(seconds?: number | null): string {
  if (seconds == null) return '—'
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} ч ${m} мин`
  if (m > 0) return `${m} мин ${sec} с`
  return `${sec} с`
}

function parseTimestamp(value: string): Date {
  // Legacy API responses may be naive UTC ("2026-12-07T11:15:00"). Browsers
  // interpret those as local time, producing a -3h shift in UTC+3.
  const naiveUtc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)
  return new Date(naiveUtc ? `${value}Z` : value)
}

export function formatDate(value?: string | null): string {
  if (!value) return '—'
  const d = parseTimestamp(value)
  if (Number.isNaN(d.getTime())) return value
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
}

export function formatTime(value?: string | null): string {
  if (!value) return '—'
  const d = parseTimestamp(value)
  if (Number.isNaN(d.getTime())) return value
  return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(d)
}

export const statusLabel: Record<string, string> = {
  unknown: 'Неизвестно', online: 'В сети', offline: 'Не в сети',
  connecting: 'Подключение', active: 'Активно', disconnected: 'Отключено',
  error: 'Ошибка', terminated: 'Завершено',
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  return 'Произошла неизвестная ошибка'
}
