import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

const SENSITIVE_ASSIGNMENTS = /((?:--)?(?:password|passwd|token|secret|api[_-]?key|private[_-]?key|authorization|cookie|credential|vnc[_-]?pass)[=\s:]+)[^\s&;,"'}\]]+/gi
const SENSITIVE_ENV = /(ADMIN_PASSWORD|VNC_SECRET_KEY|GUAC_TOKEN_KEY|GUAC_INTERNAL_TOKEN|SESSION_SECRET|POSTGRES_PASSWORD)=[^\s&;,"'}\]]+/gi

export type LogLevel = 'info' | 'warn' | 'error' | 'debug'

/** Remove anything that looks like a credential before it reaches a log. */
export function redact(input: string): string {
  return input
    .replace(SENSITIVE_ENV, '$1=***')
    .replace(SENSITIVE_ASSIGNMENTS, '$1***')
}

export class AppLogger {
  private filePath: string
  private lines: string[] = []
  private readonly maxMemoryLines = 2000

  constructor() {
    const dir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(dir, { recursive: true })
    this.filePath = path.join(dir, 'desktop.log')
  }

  private write(level: LogLevel, scope: string, message: unknown): void {
    const raw = typeof message === 'string' ? message : JSON.stringify(message)
    this.push(`${new Date().toISOString()} [${level.toUpperCase()}] [${scope}] ${redact(raw)}`)
  }

  private push(line: string): void {
    this.lines.push(line)
    if (this.lines.length > this.maxMemoryLines) this.lines.splice(0, this.lines.length - this.maxMemoryLines)
    try { fs.appendFileSync(this.filePath, line + '\n', 'utf8') } catch { /* logging must never crash the app */ }
  }

  info(scope: string, message: unknown): void { this.write('info', scope, message) }
  warn(scope: string, message: unknown): void { this.write('warn', scope, message) }
  error(scope: string, message: unknown): void { this.write('error', scope, message) }
  debug(scope: string, message: unknown): void { this.write('debug', scope, message) }

  /** Docker subprocess output is untrusted; always redact it. */
  stream(chunk: string): void {
    const text = redact(chunk.replace(/\r/g, ''))
    for (const line of text.split('\n')) {
      if (line.trim()) this.push(line)
    }
  }

  recent(limit = 300): string[] { return this.lines.slice(-Math.min(limit, this.maxMemoryLines)) }
  clearView(): void { this.lines = [] }
  getFile(): string { return this.filePath }
}

export let logger = new AppLogger()

export function initLogger(): void { logger = new AppLogger() }
