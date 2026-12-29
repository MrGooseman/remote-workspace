import { useCallback, useEffect, useRef, useState } from 'react'
import Guacamole from 'guacamole-common-js'
import type { ConnectionTicket } from '@/types'

export type GuacState = 'idle' | 'connecting' | 'waiting' | 'connected' | 'unstable' | 'disconnected' | 'error'

function safeFileName(name: string): string {
  return String(name || 'file').replace(/[\\/\x00-\x1f]+/g, '_').slice(0, 180) || 'file'
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = safeFileName(filename)
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

interface Options {
  ticket: ConnectionTicket
  container: React.RefObject<HTMLDivElement | null>
  canControl: boolean
  onState: (state: GuacState, message?: string) => void
}

/** Manages a single Guacamole client bound to a DOM container. */
export function useGuacamole({ ticket, container, canControl, onState }: Options) {
  const clientRef = useRef<any>(null)
  const mouseRef = useRef<any>(null)
  const keyboardRef = useRef<any>(null)
  const keyGuardRef = useRef<((event: KeyboardEvent) => void) | null>(null)
  const stateRef = useRef<GuacState>('idle')
  const [scale, setScale] = useState(1)
  const [resolution, setResolution] = useState({ width: 1280, height: 800 })
  const [remoteClipboard, setRemoteClipboard] = useState('')
  const remoteClipboardRef = useRef('')
  const clipboardReadGrantedRef = useRef(false)
  const reconnectRef = useRef<() => void>(() => {})
  const tunnelCheckRef = useRef<number | null>(null)
  const lastScaleRef = useRef(0)
  // Keep callbacks stable: an inline onState from the page would otherwise
  // recreate `connect` on every render and tear down a live, single-use ticket.
  const onStateRef = useRef(onState)
  onStateRef.current = onState

  const setState = useCallback((s: GuacState, message?: string) => {
    stateRef.current = s
    onStateRef.current(s, message)
  }, [])

  const dispose = useCallback(() => {
    if (keyGuardRef.current) {
      document.removeEventListener('keydown', keyGuardRef.current, true)
      document.removeEventListener('keyup', keyGuardRef.current, true)
      keyGuardRef.current = null
    }
    try { keyboardRef.current?.reset?.() } catch { /* noop */ }
    try { keyboardRef.current = null } catch { /* noop */ }
    try { mouseRef.current = null } catch { /* noop */ }
    if (tunnelCheckRef.current !== null) {
      window.clearInterval(tunnelCheckRef.current)
      tunnelCheckRef.current = null
    }
    const client = clientRef.current
    clientRef.current = null
    if (client) {
      try { client.disconnect() } catch { /* noop */ }
    }
    const el = container.current
    if (el) el.innerHTML = ''
  }, [container])

  const connect = useCallback(() => {
    dispose()
    const el = container.current
    if (!el || !ticket.token) return

    setState('connecting')
    let tunnel: any
    let client: any
    try {
      tunnel = new Guacamole.WebSocketTunnel(ticket.ws_url)
      // Long idle / laptop sleep can kill the underlying WebSocket without a
      // clean close event. Notice it on the next keepalive tick and let the
      // page show the reconnect overlay instead of a dead "connected" state.
      const tunnelCheck = window.setInterval(() => {
        try {
          const live = tunnel && typeof tunnel.isConnected === 'function' ? tunnel.isConnected() : true
          if (!live && clientRef.current === client && stateRef.current === 'connected') {
            setState('disconnected', 'Соединение потеряно после долгого бездействия')
          }
        } catch { /* transient tunnel state */ }
      }, 5000)
      tunnelCheckRef.current = tunnelCheck
      client = new Guacamole.Client(tunnel)
      clientRef.current = client

      const display = client.getDisplay()
      display.onresize = (width: number, height: number) => {
        setResolution({ width, height })
      }
      el.appendChild(display.getElement())

      // `onstatechange` passes the numeric state directly — guacamole-common-js
      // does not expose a getState() method.
      client.onstatechange = (newState: number) => {
        const names: Record<number, GuacState> = {
          [Guacamole.Client.State.IDLE]: 'idle',
          [Guacamole.Client.State.CONNECTING]: 'connecting',
          [Guacamole.Client.State.WAITING]: 'waiting',
          [Guacamole.Client.State.CONNECTED]: 'connected',
          [Guacamole.Client.State.DISCONNECTING]: 'unstable',
          [Guacamole.Client.State.DISCONNECTED]: 'disconnected',
        }
        setState(names[newState] || 'connecting')
      }

      // Remote clipboard → local clipboard. Secrets are transported only on
      // explicit remote copy/paste; their contents are never logged.
      client.onclipboard = (stream: any, mimetype: string) => {
        if (!String(mimetype || '').toLowerCase().startsWith('text/plain')) return
        const reader = new Guacamole.StringReader(stream)
        let text = ''
        reader.ontext = (part: string) => { text += part }
        reader.onend = () => {
          if (!text) return
          remoteClipboardRef.current = text
          setRemoteClipboard(text)
          // Best effort. writeText() is rejected by some browsers without a
          // user gesture/focus; the next native `copy` event below covers the
          // Ctrl+C case where the user copies inside the remote desktop.
          try { void navigator.clipboard?.writeText(text).catch(() => {}) } catch { /* browser clipboard permission */ }
        }
      }

      // RDP drive → local file. When a remote user drops a file into the
      // "Remote Workspace" drive, guacd opens a file stream to the browser.
      client.onfile = (stream: any, mimetype: string, filename: string) => {
        const reader = new Guacamole.BlobReader(stream, mimetype || 'application/octet-stream')
        reader.onend = () => {
          try { saveBlob(reader.getBlob(), filename || 'file') } catch { /* browser blocked download */ }
        }
      }

      client.onerror = (status: any) => {
        const messages: Record<number, string> = {
          100: 'Соединение закрыто сервером',
          201: 'Неверные параметры подключения',
          203: 'Сервер занят — попробуйте позже',
          204: 'Сервер не совместим с этой версией клиента',
          205: 'Неверные учётные данные удалённого компьютера',
          207: 'Соединение не найдено или истекло',
          208: 'Слишком много активных подключений',
          209: 'Ошибка конфигурации подключения',
          301: 'Не удалось связаться с guacd',
          302: 'Соединение с guacd потеряно',
          [0x0311]: 'Удалённый компьютер недоступен. Проверьте VNC/RDP-сервер и сеть.',
        }
        setState('error', messages[status?.code] || status?.message || 'Ошибка подключения')
      }

      if (canControl) {
        // Keep keystrokes typed into local form fields (chat input, selects)
        // out of the remote desktop. This capture listener is registered
        // BEFORE Guacamole.Keyboard attaches its own capture handler.
        const sendChordNow = (keysyms: number[]) => {
          for (const keysym of keysyms) client.sendKeyEvent(1, keysym)
          for (const keysym of keysyms.slice().reverse()) client.sendKeyEvent(0, keysym)
        }
        const guardLocalKeys = (event: KeyboardEvent) => {
          const target = event.target
          if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) {
            event.stopImmediatePropagation()
            return
          }
          if (event.type !== 'keydown') return
          if (!(event.ctrlKey || event.metaKey) || event.altKey) return
          // Layout-independent Ctrl+letter chords (event.code is the physical
          // key, unaffected by RU/EN layout). Guacamole.Keyboard must not see
          // these first: it preventDefaults Ctrl+V, which suppresses the
          // native paste event our clipboard bridge relies on, and its
          // printable-key holding can drop Ctrl+letter chords entirely.
          if (event.code === 'KeyV') {
            // Let the native paste event fire next (it carries the clipboard
            // data to the bridge); only stop Guacamole.Keyboard from sending
            // a stale Ctrl+V to the remote desktop first.
            event.stopImmediatePropagation()
            return
          }
          const letterByCode: Record<string, number> = { KeyA: 0x0061, KeyC: 0x0063, KeyX: 0x0078 }
          const letter = letterByCode[event.code]
          if (letter === undefined) return
          event.stopImmediatePropagation()
          // Ctrl+C: keep the native copy event (remote -> local bridge).
          if (event.code !== 'KeyC') event.preventDefault()
          sendChordNow([0xffe3, letter])
        }
        keyGuardRef.current = guardLocalKeys
        document.addEventListener('keydown', guardLocalKeys, true)
        document.addEventListener('keyup', guardLocalKeys, true)

        const mouse = new Guacamole.Mouse(display.getElement())
        // Coalesce mouse moves to one message per animation frame: during fast
        // movement only the latest position matters, and sending every event
        // floods the tunnel (and the remote side lags behind the cursor).
        // Button events are sent immediately so clicks never feel delayed.
        let pendingMove: Record<string, unknown> | null = null
        let moveFrame = 0
        let lastFlush = 0
        const flushMove = () => {
          moveFrame = 0
          lastFlush = performance.now()
          const latest = pendingMove
          pendingMove = null
          if (!latest) return
          try { client.sendMouseState(latest, true) } catch { /* session closed */ }
        }
        const sendImmediately = (mouseState: any) => {
          pendingMove = null
          try { client.sendMouseState(mouseState, true) } catch { /* session closed */ }
        }
        mouse.onmousedown = sendImmediately
        mouse.onmouseup = sendImmediately
        mouse.onmousemove = (mouseState: any) => {
          // Copy the fields: Guacamole reuses/mutates its state object.
          pendingMove = {
            x: mouseState.x, y: mouseState.y,
            left: mouseState.left, middle: mouseState.middle, right: mouseState.right,
            up: mouseState.up, down: mouseState.down,
          }
          // Leading edge: the first move after a pause goes out immediately,
          // subsequent moves within one frame are coalesced into one message.
          if (performance.now() - lastFlush >= 16) flushMove()
          else if (!moveFrame) moveFrame = window.requestAnimationFrame(flushMove)
        }
        mouseRef.current = mouse

        const keyboard = new Guacamole.Keyboard(document)
        keyboard.onkeydown = (keysym: number) => client.sendKeyEvent(1, keysym)
        keyboard.onkeyup = (keysym: number) => client.sendKeyEvent(0, keysym)
        keyboardRef.current = keyboard
      }

      client.connect('token=' + encodeURIComponent(ticket.token))
    } catch (err) {
      setState('error', err instanceof Error ? err.message : 'Не удалось запустить подключение')
    }
  }, [ticket, canControl, container, dispose, setState])

  reconnectRef.current = connect

  // Release every held key when the tab/window loses focus: after long idle,
  // switching windows or sleep, browsers never deliver keyup for keys that
  // were down, leaving Guacamole's keyboard "stuck" so further input dies.
  useEffect(() => {
    const releaseAll = () => {
      try { keyboardRef.current?.reset?.() } catch { /* noop */ }
    }
    const onVisibility = () => { if (document.hidden) releaseAll() }
    window.addEventListener('blur', releaseAll)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('blur', releaseAll)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    connect()
    return dispose
  }, [connect, dispose])

  // Auto-fit screen into container
  useEffect(() => {
    const el = container.current
    if (!el) return
    // Measure the parent, NOT the element we resize — otherwise the observer
    // feeds back on itself and shrinks the desktop to a tiny thumbnail.
    const area = el.parentElement?.parentElement || el.parentElement || el
    const apply = () => {
      const client = clientRef.current
      if (!client) return
      const display = client.getDisplay()
      const w = display.getWidth() || resolution.width
      const h = display.getHeight() || resolution.height
      const fs = !!document.querySelector('.guac-container.is-fullscreen')
      const availableW = fs ? window.innerWidth : (area.clientWidth || window.innerWidth)
      const availableH = fs ? window.innerHeight : (area.clientHeight || window.innerHeight)
      const next = Math.min((availableW - 4) / w, (availableH - 4) / h, 2)
      const s = Math.max(0.1, Math.floor(next * 100) / 100)
      // Skip redundant work on every ResizeObserver tick: re-applying the
      // same transform forces a style/layout pass during live screen updates.
      if (s !== lastScaleRef.current) {
        lastScaleRef.current = s
        display.scale(s)
        setScale(s)
      }
      el.style.width = `${w * s}px`
      el.style.height = `${h * s}px`
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(area)
    return () => ro.disconnect()
  }, [container, resolution])

  const reconnect = useCallback(() => reconnectRef.current(), [])
  const disconnect = useCallback(() => { dispose(); setState('disconnected') }, [dispose, setState])

  const sendChord = useCallback((keysyms: number[]) => {
    const client = clientRef.current
    if (!client || keysyms.length === 0) return
    for (const keysym of keysyms) client.sendKeyEvent(1, keysym)
    for (const keysym of keysyms.slice().reverse()) client.sendKeyEvent(0, keysym)
  }, [])

  const sendClipboardText = useCallback((text: string) => {
    const client = clientRef.current
    if (!client || !text) return
    try {
      const stream = client.createClipboardStream('text/plain')
      const writer = new Guacamole.StringWriter(stream)
      writer.sendText(text)
      writer.sendEnd()
    } catch { /* guacd/remote rejected clipboard */ }
  }, [])

  // Send clipboard text and only then press Ctrl+V remotely, with a delay:
  // the clipboard stream needs time to reach the remote application's
  // clipboard, otherwise Ctrl+V races it and pastes partial/merged text
  // (visible as dropped characters and glued lines, e.g. in PowerShell).
  const pasteTextToRemote = useCallback((text: string) => {
    if (!text) return
    sendClipboardText(text)
    window.setTimeout(() => sendChord([0xffe3, 0x0076]), 500) // Ctrl+V after delivery
  }, [sendClipboardText, sendChord])

  // Bridge local → remote clipboard. Two paths are needed:
  // - native `paste` event: the browser has already read the OS clipboard and
  //   exposes it through ClipboardData, so no secure-context permission is
  //   required (this is the reliable path for ordinary HTTP browser access);
  // - Ctrl+V/Cmd+V keydown fallback for Desktop App, where readText() works.
  // Ctrl+C / Ctrl+X are intentionally NOT intercepted: they go to the remote
  // desktop, whose clipboard stream comes back through onclipboard.
  // The remote → local direction (onclipboard + copy event + button) must
  // work for viewers as well, so only the paste interception is gated.
  // Paste/copy inside a local form field (chat composer etc.) must behave
  // normally in that field; clipboard bridging applies only when the remote
  // desktop canvas has focus.
  const inFormField = (target: EventTarget | null) =>
    target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable="true"]')

  // Track clipboard-read permission so the Ctrl+V chord handler only
  // intercepts the keystroke when readText() will actually succeed.
  // Otherwise it must let the native paste event happen - preventing the
  // keydown and then failing readText() would swallow the paste entirely.
  useEffect(() => {
    let alive = true
    const update = async () => {
      try {
        const status = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
        if (!alive) return
        clipboardReadGrantedRef.current = status.state === 'granted'
        status.onchange = () => { clipboardReadGrantedRef.current = status.state === 'granted' }
      } catch {
        clipboardReadGrantedRef.current = false
      }
    }
    void update()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!canControl) {
      const onCopyOnly = (event: ClipboardEvent) => {
        if (inFormField(event.target)) return
        const text = remoteClipboardRef.current
        if (!text) return
        try {
          event.clipboardData?.setData('text/plain', text)
          event.preventDefault()
        } catch { /* browser rejected ClipboardData */ }
      }
      document.addEventListener('copy', onCopyOnly, true)
      return () => document.removeEventListener('copy', onCopyOnly, true)
    }

    const onPasteEvent = (event: ClipboardEvent) => {
      if (inFormField(event.target)) return
      const text = event.clipboardData?.getData('text/plain') || ''
      if (!text) return
      event.preventDefault()
      event.stopPropagation()
      pasteTextToRemote(text)
    }

    const onPasteChord = (event: KeyboardEvent) => {
      if (inFormField(event.target)) return
      const paste = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'v'
      if (!paste) return
      // Only intercept when clipboard-read is already granted (Desktop App /
      // secure origin with permission). Otherwise let the native paste
      // event happen - it carries the clipboard data without any permission
      // and works on plain HTTP too. Intercepting and then failing readText
      // would swallow the user's Ctrl+V entirely.
      if (!clipboardReadGrantedRef.current || !navigator.clipboard?.readText) return
      event.preventDefault()
      event.stopPropagation()
      void (async () => {
        try {
          const text = await navigator.clipboard.readText()
          if (!text) return
          if (text === remoteClipboardRef.current) {
            // Already have the text; a plain remote Ctrl+V is enough.
            sendChord([0xffe3, 0x0076])
            return
          }
          pasteTextToRemote(text)
        } catch { /* browser clipboard permission or remote rejection */ }
      })()
    }

    // Remote → local via native copy: when the user presses Ctrl+C inside the
    // remote desktop, guacd answers with a clipboard stream. The following
    // browser `copy` event lets us write the cached text synchronously via
    // ClipboardData, which works even on plain HTTP (no async permission).
    const onCopyEvent = (event: ClipboardEvent) => {
      if (inFormField(event.target)) return
      const text = remoteClipboardRef.current
      if (!text) return
      try {
        event.clipboardData?.setData('text/plain', text)
        event.preventDefault()
      } catch { /* browser rejected ClipboardData */ }
    }

    document.addEventListener('paste', onPasteEvent, true)
    document.addEventListener('copy', onCopyEvent, true)
    document.addEventListener('keydown', onPasteChord, true)
    return () => {
      document.removeEventListener('paste', onPasteEvent, true)
      document.removeEventListener('copy', onCopyEvent, true)
      document.removeEventListener('keydown', onPasteChord, true)
    }
  }, [canControl, sendChord, sendClipboardText, pasteTextToRemote])

  const sendFileToDrive = useCallback((file: File) => {
    const client = clientRef.current
    if (!client || !client.createFileStream) return false
    try {
      const stream = client.createFileStream(file.type || 'application/octet-stream', safeFileName(file.name))
      const writer = new Guacamole.BlobWriter(stream)
      writer.sendBlob(file)
      return true
    } catch { return false }
  }, [])

  const copyRemoteClipboard = useCallback(async () => {
    const text = remoteClipboardRef.current
    if (!text) return false
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch { return false }
  }, [])

  return {
    reconnect, disconnect, scale, resolution,
    sendChord, sendClipboardText, pasteTextToRemote, sendFileToDrive,
    remoteClipboard, copyRemoteClipboard,
  }
}
