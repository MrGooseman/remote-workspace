import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { Button } from '@/components/ui'
import type { RemoteViewerHandle, RemoteViewerProps } from './types'

const RUSTDESK_URL_KEY = 'rw_rustdesk_web_url'

export function getRustDeskWebUrl(): string {
  try {
    return localStorage.getItem(RUSTDESK_URL_KEY)
      || (import.meta.env.VITE_RUSTDESK_WEB_URL as string | undefined)
      || ''
  } catch {
    return ''
  }
}

/**
 * Beta engine: embeds the self-hosted RustDesk web client in an iframe.
 * Input, clipboard and file transfer are handled inside the embedded client
 * (the host page cannot inject them into a cross-origin frame), so the
 * imperative API is intentionally a no-op here.
 */
const RustDeskViewer = forwardRef<RemoteViewerHandle, RemoteViewerProps>(function RustDeskViewer(
  { onState, onMetrics }, ref,
) {
  const [url, setUrl] = useState(getRustDeskWebUrl)
  const [draft, setDraft] = useState('')

  useImperativeHandle(ref, () => ({
    sendChord: () => {},
    pasteText: () => {},
    copyRemoteClipboard: async () => false,
    sendFile: () => {},
  }), [])

  useEffect(() => {
    onMetrics({ scale: 1, resolution: { width: 0, height: 0 } })
    onState(url ? 'connecting' : 'idle', url ? undefined : 'Укажите адрес RustDesk web-клиента')
  }, [url, onState, onMetrics])

  if (!url) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-lg bg-[#0c1018] p-6 text-center text-white/70">
        <p className="text-sm font-semibold">RustDesk web-клиент не настроен</p>
        <p className="max-w-md text-xs text-white/45">
          Введите адрес web-клиента вашего self-hosted RustDesk (hbbs/hbbr), например
          <span className="font-mono"> http://26.8.80.0:21118</span>. Он сохранится только на этом ПК.
        </p>
        <div className="flex w-full max-w-md gap-2">
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="http://26.8.80.0:21118"
            aria-label="Адрес RustDesk web-клиента"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-brand-400"
          />
          <Button onClick={() => {
            const next = draft.trim()
            if (!next) return
            try { localStorage.setItem(RUSTDESK_URL_KEY, next) } catch { /* storage unavailable */ }
            setUrl(next)
          }}>Открыть</Button>
        </div>
      </div>
    )
  }

  return (
    <iframe
      src={url}
      title="RustDesk web-клиент"
      allow="clipboard-read; clipboard-write; fullscreen"
      onLoad={() => onState('connected')}
      className="h-full w-full rounded-lg border-0 bg-black shadow-2xl"
    />
  )
})

export default RustDeskViewer
