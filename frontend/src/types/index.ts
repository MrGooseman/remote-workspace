export type Role = 'admin' | 'user'

export interface User {
  id: number
  username: string
  role: Role
  is_active: boolean
  can_control_remote: boolean
  created_at?: string | null
  last_login?: string | null
}

export interface Computer {
  id: number
  public_id?: string
  name: string
  description: string | null
  host: string
  port: number
  protocol: string
  status: 'unknown' | 'online' | 'offline'
  allow_control: boolean
  has_vnc_password: boolean
  screen_width?: number | null
  screen_height?: number | null
  screen_preset?: string | null
  rdp_username?: string
  rdp_domain?: string
  rdp_security?: string
  no_password?: boolean
  shadow_mode?: boolean
  shadow_active?: boolean
  perf_preset?: string
  created_at?: string | null
}

export interface ConnectionTicket {
  connection_ref: string
  ws_url: string
  token: string
  mode: 'control' | 'view'
  can_control: boolean
  expires_in_seconds: number
}

export interface ConnectionLogEntry {
  id: number
  user_id: number
  username?: string | null
  computer_id: number
  computer_name?: string | null
  connected_at?: string | null
  disconnected_at?: string | null
  duration_seconds?: number | null
  status: string
  client_ip?: string | null
  protocol: string
  can_control: boolean
  disconnect_reason?: string | null
}

export interface ActiveConnection {
  connection_ref: string
  user_id: number
  username: string
  computer_id: number
  computer_name: string
  connected_at?: string | null
  duration_seconds: number
  can_control: boolean
  client_ip?: string | null
  protocol: string
  mode: string
  joined?: boolean
}

export interface AuditEntry {
  id: number
  actor_user_id?: number | null
  actor_username?: string | null
  action: string
  details?: string | null
  created_at?: string | null
  computer_id?: number | null
  computer_name?: string | null
}

export interface ChatMessage {
  id: number
  computer_id: number
  user_id: number
  username: string
  message: string
  created_at?: string | null
}

export interface SharedFile {
  id: string
  name: string
  size: number
  content_type?: string
  created_at?: string | null
  actor_username?: string | null
}

export interface Paginated<T> { items: T[]; total: number }

export interface AdminSettings {
  app_name: string
  protocol: string
  guacd_host: string
  guacd_port: number
  guac_ws_path: string
  default_width: number
  default_height: number
  default_dpi: number
  session_ttl_minutes: number
  max_failed_logins: number
  lockout_minutes: number
  environment: string
}
