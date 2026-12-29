import { apiDownload, get, patch, post, del, put, qs } from './api'
import type {
  ActiveConnection, AdminSettings, AuditEntry, Computer, ConnectionLogEntry,
  ChatMessage, ConnectionTicket, Paginated, SharedFile, User,
} from '@/types'

export const authApi = {
  me: () => get<User>('/api/auth/me'),
  login: (username: string, password: string) => post<{ user: User; app_name: string }>('/api/auth/login', { username, password }),
  logout: () => post<void>('/api/auth/logout'),
  publicConfig: () => get<{ app_name: string; ws_path: string; protocol: string }>('/api/auth/config'),
}

export const usersApi = {
  list: (params: { q?: string; role?: string; is_active?: boolean; limit?: number; offset?: number }) =>
    get<Paginated<User>>('/api/users' + qs(params)),
  create: (data: { username: string; password: string; role: string; is_active: boolean; can_control_remote: boolean }) =>
    post<User>('/api/users', data),
  update: (id: number, data: { username?: string; role?: string; is_active?: boolean; can_control_remote?: boolean }) =>
    patch<User>(`/api/users/${id}`, data),
  block: (id: number) => post<User>(`/api/users/${id}/block`),
  unblock: (id: number) => post<User>(`/api/users/${id}/unblock`),
  resetPassword: (id: number, new_password: string) => post<User>(`/api/users/${id}/password`, { new_password }),
  resetSessions: (id: number) => post<{ revoked: number }>(`/api/users/${id}/reset-sessions`),
  remove: (id: number) => del<void>(`/api/users/${id}`),
  getComputers: (id: number) => get<{ computer_ids: number[] }>(`/api/users/${id}/computers`),
  setComputers: (id: number, computer_ids: number[]) => put<{ computer_ids: number[] }>(`/api/users/${id}/computers`, { computer_ids }),
  history: (id: number, limit = 50) =>
    get<Paginated<{ id: number; action: string; created_at: string | null; details: string | null }>>(`/api/users/${id}/history?limit=${limit}`),
}

export interface ComputerPayload {
  name: string
  description?: string | null
  host: string
  port: number
  protocol: string
  vnc_password?: string | null
  allow_control: boolean
  extra_settings?: Record<string, unknown> | null
}

export const computersApi = {
  list: () => get<Computer[]>('/api/computers'),
  assigned: () => get<Computer[]>('/api/computers/assigned'),
  get: (id: number) => get<Computer>(`/api/computers/${id}`),
  status: (id: number) => get<{ id: number; status: string; reachable: boolean; latency_ms?: number | null }>(`/api/computers/${id}/status`),
  test: (id: number) => post<{ reachable: boolean; status: string; message: string }>(`/api/computers/${id}/test`),
  create: (data: ComputerPayload) => post<Computer>('/api/computers', data),
  update: (id: number, data: Partial<ComputerPayload> & { clear_vnc_password?: boolean; force?: boolean }) => patch<Computer>(`/api/computers/${id}`, data),
  remove: (id: number) => del<void>(`/api/computers/${id}`),
}

export const filesApi = {
  list: (computerId: number) => get<{ items: SharedFile[] }>(`/api/files${qs({ computer_id: computerId })}`),
  upload: (computerId: number, file: File) => {
    const form = new FormData()
    form.append('computer_id', String(computerId))
    form.append('file', file)
    return post<SharedFile>('/api/files', form)
  },
  download: (computerId: number, fileId: string, name: string) =>
    apiDownload(`/api/files/${encodeURIComponent(fileId)}/download${qs({ computer_id: computerId })}`, name),
  remove: (computerId: number, fileId: string) =>
    del<void>(`/api/files/${encodeURIComponent(fileId)}${qs({ computer_id: computerId })}`),
}

export const chatApi = {
  list: (computerId: number, afterId = 0, limit = 100) =>
    get<{ items: ChatMessage[] }>(`/api/chat${qs({ computer_id: computerId, after_id: afterId, limit })}`),
  send: (computerId: number, message: string) =>
    post<ChatMessage>('/api/chat', { computer_id: computerId, message }),
  remove: (computerId: number, messageId: number) =>
    del<void>(`/api/chat/${messageId}${qs({ computer_id: computerId })}`),
}

export const connectionsApi = {
  create: (data: { computer_id: number; mode: 'control' | 'view'; width: number; height: number; dpi: number }) =>
    post<ConnectionTicket>('/api/connections', data),
  adhoc: (data: { host: string; port?: number; protocol: 'rdp' | 'vnc'; username?: string; password?: string }) =>
    post<{ computer_id: number; public_id: string; host: string; port: number; protocol: string }>('/api/connections/adhoc', data),
  disconnect: (ref: string) => post<{ ok: boolean }>(`/api/connections/${ref}/disconnect`),
  terminate: (ref: string) => post<{ ok: boolean }>(`/api/connections/${ref}/terminate`),
  active: () => get<Paginated<ActiveConnection>>('/api/connections/active'),
  activeMine: () => get<ActiveConnection[]>('/api/connections/active/mine'),
  history: (params: { limit?: number; offset?: number; only_mine?: boolean }) =>
    get<Paginated<ConnectionLogEntry>>('/api/connections/history' + qs(params)),
}

export interface SoftwareItem {
  key: string
  title: string
  description: string
  kind: 'vnc' | 'radminvpn'
  filename: string
  size: number | null
  sha256: string
  official_url: string
  available: boolean
}

export const downloadsApi = {
  list: () => get<SoftwareItem[]>('/api/downloads'),
  download: (key: string, filename: string) => apiDownload(`/api/downloads/${encodeURIComponent(key)}/download`, filename),
}

export const adminApi = {
  logs: (params: { q?: string; action?: string; computer_id?: number; unassigned?: boolean; limit?: number; offset?: number }) =>
    get<Paginated<AuditEntry>>('/api/admin/logs' + qs(params)),
  settings: () => get<AdminSettings>('/api/admin/settings'),
  system: () => get<{ users: number; admins: number }>('/api/admin/system'),
}
