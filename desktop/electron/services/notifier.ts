import { Notification } from 'electron'
import { logger } from '../utils/logger'

export type NoticeKind = 'info' | 'success' | 'warning' | 'error'

export class Notifier {
  private enabled = true
  private last = new Map<string, number>()
  private readonly throttleMs = 5000

  setEnabled(value: boolean): void { this.enabled = value }

  show(title: string, body: string, kind: NoticeKind = 'info', dedupeKey?: string): void {
    logger.info('notify', `${kind}: ${title} — ${body}`)
    if (!this.enabled || !Notification.isSupported()) return
    const now = Date.now()
    if (dedupeKey) {
      const prev = this.last.get(dedupeKey) || 0
      if (now - prev < this.throttleMs) return
      this.last.set(dedupeKey, now)
    }
    try {
      const n = new Notification({ title: `Remote Workspace — ${title}`, body, silent: kind === 'info' })
      n.show()
    } catch (err) {
      logger.warn('notify', 'failed to show notification: ' + String(err))
    }
  }
}

export const notifier = new Notifier()
