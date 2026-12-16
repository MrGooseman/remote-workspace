import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { api } from '../services/ipc'

interface WebViewElement extends HTMLElement {
  src: string
  addEventListener: (type: string, listener: (e: Event) => void) => void
}

declare global {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string
        allowpopups?: boolean | string
        preload?: string
        partition?: string
      }
    }
  }
}

/** Embeds the existing Remote Workspace web UI inside the main Desktop App window. */
export default function WebAppPane({ route, serviceUrl, className = '', style }: {
  route: string
  serviceUrl: string
  className?: string
  style?: CSSProperties
}) {
  const ref = useRef<WebViewElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const target = serviceUrl.replace(/\/$/, '') + route
    if (el.getAttribute('src') !== target) el.setAttribute('src', target)
  }, [route, serviceUrl])

  return (
    <div className={`webapp-pane ${className}`} style={style}>
      <webview
        ref={ref as any}
        src={serviceUrl.replace(/\/$/, '') + route}
        preload={api.webviewPreloadPath}
        allowpopups={false}
        style={{ width: '100%', height: '100%', border: 0, display: 'flex' }}
      />
    </div>
  )
}
