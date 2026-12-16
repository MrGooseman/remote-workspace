export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  const rawBody = options.body
  const isForm = typeof FormData !== 'undefined' && rawBody instanceof FormData
  const isBinary = typeof Blob !== 'undefined' && rawBody instanceof Blob
  const isUrlEncoded = typeof URLSearchParams !== 'undefined' && rawBody instanceof URLSearchParams
  if (rawBody && !isForm && !isBinary && !isUrlEncoded && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')

  const csrf = document.cookie.split('; ').find(c => c.startsWith('rw_csrf='))?.split('=')[1]
  if (csrf && !headers.has('X-CSRF-Token')) headers.set('X-CSRF-Token', decodeURIComponent(csrf))

  let response: Response
  try {
    response = await fetch(path, { ...options, headers, credentials: 'include' })
  } catch {
    throw new ApiError('Не удалось связаться с сервером. Проверьте соединение.', 0)
  }

  if (response.status === 204) return undefined as T

  let payload: any = null
  const text = await response.text()
  if (text) {
    try { payload = JSON.parse(text) } catch { payload = { detail: text } }
  }

  if (!response.ok) {
    let detail = `Ошибка запроса (${response.status})`
    if (typeof payload?.detail === 'string') detail = payload.detail
    else if (Array.isArray(payload?.detail)) {
      const parts = payload.detail.map((item: any) => {
        const where = Array.isArray(item?.loc) ? item.loc.filter((p: any) => p !== 'body').join('.') : ''
        return `${where ? `${where}: ` : ''}${item?.msg || 'validation error'}`
      }).filter(Boolean)
      if (parts.length) detail = parts.join('; ')
    }
    throw new ApiError(detail, response.status)
  }
  return payload as T
}

export const get = <T,>(p: string) => apiFetch<T>(p)
function encodeBody(body: unknown): BodyInit | undefined {
  if (body === undefined) return undefined
  if (typeof FormData !== 'undefined' && body instanceof FormData) return body
  if (typeof Blob !== 'undefined' && body instanceof Blob) return body
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return body
  if (typeof body === 'string') return body
  return JSON.stringify(body)
}

export const post = <T,>(p: string, body?: unknown) => apiFetch<T>(p, { method: 'POST', body: encodeBody(body) })
export const patch = <T,>(p: string, body: unknown) => apiFetch<T>(p, { method: 'PATCH', body: encodeBody(body) })
export const put = <T,>(p: string, body: unknown) => apiFetch<T>(p, { method: 'PUT', body: encodeBody(body) })
export const del = <T,>(p: string) => apiFetch<T>(p, { method: 'DELETE' })

export async function apiDownload(path: string, filename: string): Promise<void> {
  const response = await fetch(path, { credentials: 'include' })
  if (!response.ok) throw new ApiError(`Ошибка загрузки файла (${response.status})`, response.status)
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const sp = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
  })
  const s = sp.toString()
  return s ? `?${s}` : ''
}
