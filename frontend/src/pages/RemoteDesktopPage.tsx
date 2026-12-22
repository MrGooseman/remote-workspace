import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Maximize2, Minimize2, PlugZap, RefreshCw, LogOut, Keyboard,
  Users, MousePointer2, Activity, AlertTriangle, FolderOpen, MessageCircle, ClipboardPaste, ChevronLeft, ChevronRight, X,
} from 'lucide-react'
import { useToast } from '@/context/ToastContext'
import { useAuth } from '@/context/AuthContext'
import { Badge, Button, Modal, Spinner, StatusDot } from '@/components/ui'
import ChatPanel from '@/components/ChatPanel'
import { computersApi, connectionsApi, filesApi } from '@/services/endpoints'
import type { GuacState } from '@/hooks/useGuacamole'
import GuacamoleViewer from '@/components/remote/GuacamoleViewer'
import RustDeskViewer from '@/components/remote/RustDeskViewer'
import { readRemoteEngine, saveRemoteEngine, type RemoteEngineId, type RemoteMetrics, type RemoteViewerHandle } from '@/components/remote/types'
import type { Computer, ConnectionTicket } from '@/types'
import { errorMessage, formatDuration } from '@/utils/format'
import { DEFAULT_SCREEN_PRESET, SCREEN_PRESETS, screenPresetName } from '@/utils/screenPresets'

/** Isolated 1s timer so the whole remote page (canvas + chat) does not rerender every second. */
function SessionTimer({ running }: { running: boolean }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setSeconds(s => s + 1), 1000)
    return () => clearInterval(id)
  }, [running])
  return <>{formatDuration(seconds)}</>
}

const stateLabels: Record<GuacState, string> = {
  idle: 'Ожидание', connecting: 'Подключение…', waiting: 'Ожидание экрана…',
  connected: 'Подключено', unstable: 'Нестабильное соединение', disconnected: 'Отключено', error: 'Ошибка',
}

export default function RemoteDesktopPage() {
  const { computerId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { notify } = useToast()
  const { user } = useAuth()
  // Engine adapter: the page shell no longer talks to Guacamole directly.
  const viewerRef = useRef<RemoteViewerHandle>(null)
  const [engine, setEngine] = useState<RemoteEngineId>(readRemoteEngine)
  const [metrics, setMetrics] = useState<RemoteMetrics | null>(null)
  const [remoteClipboard, setRemoteClipboard] = useState('')
  const [computer, setComputer] = useState<Computer | null>(null)
  const [ticket, setTicket] = useState<ConnectionTicket | null>(null)
  const [ticketError, setTicketError] = useState('')
  const [state, setState] = useState<GuacState>('connecting')
  const [stateMessage, setStateMessage] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const [screen, setScreen] = useState({ width: 1280, height: 800 })
  const [screenPreset, setScreenPreset] = useState(DEFAULT_SCREEN_PRESET)
  const [showHelp, setShowHelp] = useState(false)
  const [panelOpen, setPanelOpen] = useState(() => window.matchMedia('(min-width: 1280px)').matches)
  const [unreadChat, setUnreadChat] = useState(0)
  const panelOpenRef = useRef(panelOpen)
  const lastSeenChatIdRef = useRef(0)
  const stateRef = useRef<GuacState>('connecting')
  const recoveryRef = useRef({ attempts: 0, lastAt: 0 })
  // Set when the user deliberately leaves: no auto-reconnect afterwards.
  const leavingRef = useRef(false)
  const reconnectRef = useRef<(overrideScreen?: { width: number; height: number }) => Promise<void>>(async () => {})
  panelOpenRef.current = panelOpen
  const [dragOver, setDragOver] = useState(false)
  const [ctrlAltDel, setCtrlAltDel] = useState(false)

  const computer_id = Number(computerId)
  const requestedMode: 'control' | 'view' = searchParams.get('mode') === 'view' ? 'view' : 'control'
  const resolutionStorageKey = `rw_remote_resolution_${user?.id || 'guest'}_${computer_id}`

  // Dropping a file anywhere on the page must not navigate away from the app.
  useEffect(() => {
    const preventFileDrop = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    window.addEventListener('dragover', preventFileDrop)
    window.addEventListener('drop', preventFileDrop)
    return () => {
      window.removeEventListener('dragover', preventFileDrop)
      window.removeEventListener('drop', preventFileDrop)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const start = async () => {
      try {
        const comp = await computersApi.get(computer_id)
        if (cancelled) return
        setComputer(comp)
        // Fresh mount/page: an earlier deliberate exit no longer applies.
        leavingRef.current = false
        let savedPreset: string | null = null
        try { savedPreset = window.localStorage.getItem(resolutionStorageKey) } catch { /* optional local preference */ }
        const presetName = screenPresetName(savedPreset || comp.screen_preset, comp.screen_width, comp.screen_height)
        const preset = SCREEN_PRESETS[presetName] || SCREEN_PRESETS[DEFAULT_SCREEN_PRESET]
        const nextScreen = { width: preset.width, height: preset.height }
        setScreenPreset(presetName)
        setScreen(nextScreen)
        // The RustDesk engine connects inside its own web client: no
        // Guacamole ticket (and no VNC session) is created for it.
        if (engine === 'guacamole') {
          const t = await connectionsApi.create({
            computer_id, mode: requestedMode,
            width: nextScreen.width, height: nextScreen.height, dpi: 96,
          })
          if (cancelled) return
          setTicket(t)
        }
      } catch (err) {
        if (!cancelled) {
          const message = errorMessage(err)
          setTicketError(message)
          notify(message, 'error', computer_id)
        }
      }
    }
    void start()
    return () => { cancelled = true }
  }, [computer_id, resolutionStorageKey, requestedMode, engine])

  const setFullscreenMode = async (value: boolean) => {
    setFullscreen(value)
    try {
      const bridge = window.desktopApi?.setFullscreen
      if (bridge) {
        await bridge(value)
        return
      }
      if (value) await document.documentElement.requestFullscreen?.()
      else if (document.fullscreenElement) await document.exitFullscreen?.()
    } catch {
      // Ignore unsupported fullscreen APIs; CSS still fills the viewport.
    }
  }

  const handleState = (s: GuacState, message?: string) => {
    stateRef.current = s
    setState(s)
    setStateMessage(message || '')
    if (s === 'error' && message) notify(message, 'error', computer_id)
    if (s === 'connected') {
      recoveryRef.current = { attempts: 0, lastAt: 0 }
      notify('Соединение с рабочим столом установлено', 'success', computer_id)
    }
    // No immediate auto-reconnect here: a drop while the tab is visible is
    // either intentional (leave) or needs the user's choice in the overlay.
    // Idle drops are recovered only when the tab becomes visible again.
  }

  const reconnect = async (overrideScreen?: { width: number; height: number }) => {
    // Tickets are single-use and short-lived: always request a fresh one.
    const nextScreen = overrideScreen || screen
    try {
      const t = await connectionsApi.create({
        computer_id,
        mode: (ticket?.mode || requestedMode) as 'control' | 'view',
        width: nextScreen.width, height: nextScreen.height, dpi: 96,
      })
      setTicketError('')
      setState('connecting')
      setStateMessage('')
      setTicket(t)
    } catch (err) {
      const message = errorMessage(err)
      setTicketError(message)
      notify(message, 'error', computer_id)
    }
  }
  reconnectRef.current = reconnect

  // Long idle: the browser throttles a hidden tab, guacd stops hearing sync
  // replies and drops the session, so input silently dies. Recover on our own:
  // reconnect with a fresh ticket when the tab becomes visible again, with a
  // small backoff and attempt cap. Never for an intentional exit.
  const maybeRecover = useCallback(() => {
    if (document.visibilityState !== 'visible' || leavingRef.current) return
    const s = stateRef.current
    if (s !== 'error' && s !== 'disconnected') return
    const now = Date.now()
    const recovery = recoveryRef.current
    if (recovery.attempts >= 5 || now - recovery.lastAt < 8000) return
    recoveryRef.current = { attempts: recovery.attempts + 1, lastAt: now }
    notify('Соединение прервалось после бездействия — переподключаемся автоматически…', 'info', computer_id)
    void reconnectRef.current()
  }, [notify, computer_id])

  useEffect(() => {
    document.addEventListener('visibilitychange', maybeRecover)
    return () => document.removeEventListener('visibilitychange', maybeRecover)
  }, [maybeRecover])

  const applyScreenPreset = (name: string) => {
    const preset = SCREEN_PRESETS[name]
    if (!preset) return
    const nextScreen = { width: preset.width, height: preset.height }
    setScreenPreset(name)
    setScreen(nextScreen)
    try { window.localStorage.setItem(resolutionStorageKey, name) } catch { /* optional local preference */ }
    setState('connecting')
    setStateMessage('')
    void reconnect(nextScreen).catch(err => notify(errorMessage(err), 'error', computer_id))
  }

  const uploadDroppedFiles = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (!list.length) return
    try {
      for (const file of list) {
        if (computer?.protocol === 'rdp' && ticket?.can_control) viewerRef.current?.sendFile(file)
        await filesApi.upload(computer_id, file)
        notify(`Файл «${file.name}» отправлен в общий доступ`, 'success', computer_id)
      }
    } catch (err) { notify(errorMessage(err), 'error', computer_id) }
  }

  // Stable callbacks: the viewers push these from effects.
  const handleMetrics = useCallback((next: RemoteMetrics) => {
    setMetrics(prev => prev && prev.scale === next.scale
      && prev.resolution.width === next.resolution.width
      && prev.resolution.height === next.resolution.height ? prev : next)
  }, [])
  const handleRemoteClipboard = useCallback((text: string) => setRemoteClipboard(text), [])

  const leave = async () => {
    // Intentional exit: suppress any idle auto-reconnect from this point.
    leavingRef.current = true
    if (ticket) {
      try { await connectionsApi.disconnect(ticket.connection_ref); notify('Сессия удалённого стола завершена', 'info', computer_id) } catch { /* noop */ }
    }
    navigate('/app')
  }

  // Dedicated header button: paste the LOCAL clipboard text straight into the
  // remote desktop. Always visible (not hidden in the xl-only side panel,
  // and not routed through chat).
  const pasteLocalClipboard = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    if (state !== 'connected') {
      notify('Сначала дождитесь подключения к рабочему столу', 'error', computer_id)
      return
    }
    try {
      const text = await navigator.clipboard.readText()
      if (!text) {
        notify('Локальный буфер обмена пуст: сначала скопируйте текст на своём ПК (Ctrl+C)', 'error', computer_id)
        return
      }
      viewerRef.current?.pasteText(text) // clipboard stream, then Ctrl+V after delivery delay
      notify(`Текст вставлен на удалённый ПК (${text.length} символов)`, 'success', computer_id)
    } catch {
      notify(navigator.clipboard
        ? 'Браузер запретил чтение буфера обмена. Разрешите доступ: значок замка слева от адреса → «Настройки сайта» → «Буфер обмена» → «Разрешить», затем обновите страницу. Либо кликните по экрану и нажмите Ctrl+V'
        : 'На этом адресе браузер не даёт доступ к буферу обмена. Откройте сайт через http://127.0.0.1 или в Desktop App, либо кликните по экрану и нажмите Ctrl+V', 'error', computer_id)
    }
  }

  // (Clipboard auto-sync was removed: browsers only allow it on secure
  // origins, so the single manual paste button above is the supported path.)

  const handleNewChatMessages = useCallback((info: { count: number; senderName?: string; maxId: number }) => {
    if (info.maxId > lastSeenChatIdRef.current) lastSeenChatIdRef.current = info.maxId
    if (panelOpenRef.current) return
    setUnreadChat(prev => Math.min(prev + info.count, 99))
    notify(info.senderName ? `Новое сообщение в чате от ${info.senderName}` : 'Новое сообщение в чате', 'info', computer_id)
  }, [notify, computer_id])

  const togglePanel = () => {
    const next = !panelOpen
    if (next) setUnreadChat(0)
    panelOpenRef.current = next
    setPanelOpen(next)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullscreen) void setFullscreenMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen])

  const statusTone = useMemo(() => {
    if (state === 'connected') return 'green' as const
    if (state === 'error') return 'red' as const
    if (state === 'unstable') return 'amber' as const
    return 'blue' as const
  }, [state])

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-[#11151f] text-white">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 bg-[#171c28] px-3 sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{computer?.name || 'Удалённый рабочий стол'}</p>
          <p className="hidden text-[11px] text-white/40 sm:block">Общий экран · VNC · {ticket?.mode === 'control' ? 'режим управления' : 'только просмотр'}</p>
        </div>
        <Badge tone={statusTone}><StatusDot status={state === 'connected' ? 'active' : state === 'error' ? 'error' : 'connecting'} /> {stateLabels[state]}</Badge>
        <span className="hidden items-center gap-1.5 font-mono text-xs text-white/50 md:flex"><Activity className="h-3.5 w-3.5" /> <SessionTimer running={state === 'connected'} /></span>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* Screen area */}
        <div className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-[#0c1018] p-2 sm:p-6">
          <div className="pointer-events-none absolute inset-0 bg-grid opacity-[0.04]" />
          <div
            className={`guac-container relative flex items-center justify-center ${fullscreen ? 'is-fullscreen' : ''} ${dragOver ? 'ring-2 ring-emerald-400' : ''}`}
            onMouseDownCapture={() => {
              // Clicking the screen hands keyboard focus to the remote desktop:
              // otherwise Enter/Space keep activating the last focused local
              // button (system keys, paste button) instead of reaching Windows.
              const active = document.activeElement
              if (active instanceof HTMLElement && active !== document.body) active.blur()
            }}
            onDragOver={e => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); void uploadDroppedFiles(e.dataTransfer.files) }}
          >
            {engine === 'guacamole'
              ? <GuacamoleViewer
                  ref={viewerRef}
                  ticket={ticket}
                  canControl={ticket?.can_control ?? true}
                  onState={handleState}
                  onRemoteClipboard={handleRemoteClipboard}
                  onMetrics={handleMetrics}
                />
              : <RustDeskViewer
                  ref={viewerRef}
                  ticket={null}
                  canControl
                  onState={handleState}
                  onRemoteClipboard={handleRemoteClipboard}
                  onMetrics={handleMetrics}
                />}
          </div>

          {engine === 'guacamole' && !ticket && !ticketError && <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-white/70">
            <Spinner className="h-9 w-9 text-brand-400" />
            <p className="text-sm font-medium">Устанавливаем защищённое соединение…</p>
            <p className="text-xs text-white/40">Проверяем права и подготавливаем VNC-сессию</p>
          </div>}

          {ticketError && <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400"><AlertTriangle className="h-7 w-7" /></div>
            <h2 className="text-lg font-bold">Не удалось подключиться</h2>
            <p className="max-w-md text-sm text-white/60">{ticketError}</p>
            <Button variant="secondary" onClick={() => navigate('/app')}>Вернуться в кабинет</Button>
          </div>}

          {(state === 'error' || state === 'disconnected') && ticket && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-[#0c1018]/92 p-6 text-center backdrop-blur-sm">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400"><PlugZap className="h-7 w-7" /></div>
              <h2 className="text-lg font-bold">{state === 'error' ? 'Соединение потеряно' : 'Сессия завершена'}</h2>
              <p className="max-w-md text-sm text-white/60">{stateMessage || 'Проверьте доступность компьютера и попробуйте подключиться снова.'}</p>
              <div className="flex gap-2">
                <Button onClick={() => void reconnect()}><RefreshCw className="h-4 w-4" /> Повторное подключение</Button>
                <Button variant="secondary" onClick={() => void leave()}>Выйти</Button>
              </div>
            </div>
          )}
        </div>

        {/* Edge tab toggling the right panel: sits on the screen's right edge
            (or on the panel's left edge while open on wide screens). */}
        <button
          onClick={togglePanel}
          aria-expanded={panelOpen}
          aria-label={panelOpen ? 'Скрыть правую панель' : 'Показать правую панель'}
          title="Правая панель"
          style={{ right: panelOpen ? 'min(20rem, 88vw)' : 0 }}
          className="fixed top-1/2 z-50 flex -translate-y-1/2 items-center justify-center rounded-l-lg bg-brand-600 px-1.5 py-3 text-white shadow-lg transition-all duration-300 hover:bg-brand-500">
          {panelOpen ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          {unreadChat > 0 && !panelOpen && (
            <span className="absolute -left-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{unreadChat}</span>
          )}
        </button>

        {/* Right panel: animated slide-out drawer on all screen widths. */}
        {panelOpen && (
          <div className="fixed inset-0 z-30 bg-black/50" onClick={() => setPanelOpen(false)} aria-hidden="true" />
        )}
        <aside
          aria-hidden={!panelOpen || undefined}
          className={`fixed inset-y-0 right-0 z-40 flex w-80 max-w-[88vw] flex-col gap-4 overflow-y-auto border-l border-white/10 bg-[#171c28] p-4 shadow-2xl transition-transform duration-300 ease-in-out ${panelOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'}`}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">Панель</span>
            <button onClick={() => setPanelOpen(false)} aria-label="Закрыть панель" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
          </div>
          <div className="space-y-2">
            <label className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-white/70" title="Движок отображения экрана. RustDesk — бета, требует self-hosted hbbs/hbbr.">
              <span>Движок экрана <span className="text-[9px] font-bold uppercase text-amber-300">бета</span></span>
              <select value={engine} onChange={e => {
                const next = e.target.value as RemoteEngineId
                saveRemoteEngine(next)
                setEngine(next)
                notify('Движок переключён — перезагружаю экран', 'info', computer_id)
                window.setTimeout(() => window.location.reload(), 400)
              }} className="max-w-[130px] bg-transparent text-white outline-none" aria-label="Движок экрана">
                <option value="guacamole" className="text-ink-800">Guacamole (VNC)</option>
                <option value="rustdesk" className="text-ink-800">RustDesk (бета)</option>
              </select>
            </label>
            {engine === 'guacamole' && ticket?.can_control && (
              <button onClick={e => void pasteLocalClipboard(e)} title="Вставить текст из локального буфера обмена на удалённый ПК" className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-2 text-xs font-semibold text-white shadow hover:bg-brand-500" aria-label="Вставить текст с моего ПК">
                <ClipboardPaste className="h-4 w-4" /> Вставить текст
              </button>
            )}
            {engine === 'rustdesk' && (
              <p className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-[11px] leading-relaxed text-white/45">
                Ввод, буфер обмена и файлы работают внутри окна RustDesk.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => void setFullscreenMode(!fullscreen)} className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-2 text-xs font-semibold text-white/75 hover:bg-white/10 hover:text-white" aria-label="Полный экран">
                {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />} {fullscreen ? 'Свернуть' : 'Полный экран'}
              </button>
              <button onClick={() => setShowHelp(true)} className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-2 text-xs font-semibold text-white/75 hover:bg-white/10 hover:text-white" aria-label="Справка">
                <Keyboard className="h-4 w-4" /> Справка
              </button>
            </div>
            <label className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-white/70" title="Разрешение для этого ПК">
              <span>Разрешение экрана</span>
              <select value={screenPreset} onChange={e => applyScreenPreset(e.target.value)} className="max-w-[150px] bg-transparent text-white outline-none" aria-label="Разрешение экрана">
                {Object.entries(SCREEN_PRESETS).map(([key, preset]) => <option key={key} value={key} className="text-ink-800">{preset.label}</option>)}
              </select>
            </label>
            <Button variant="danger" className="w-full" onClick={() => void leave()}><LogOut className="h-4 w-4" /> Выйти</Button>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-white/35">Сессия</p>
            <div className="mt-3 space-y-2.5 text-xs">
              <div className="flex justify-between"><span className="text-white/45">Статус</span><span className="font-medium text-white/85">{stateLabels[state]}</span></div>
              <div className="flex justify-between"><span className="text-white/45">Длительность</span><span className="font-mono text-white/85"><SessionTimer running={state === 'connected'} /></span></div>
              <div className="flex justify-between"><span className="text-white/45">Масштаб</span><span className="font-mono text-white/85">{metrics ? `${Math.round(metrics.scale * 100)}%` : '—'}</span></div>
              <div className="flex justify-between"><span className="text-white/45">Разрешение</span><span className="font-mono text-white/85">{metrics && metrics.resolution.width ? `${metrics.resolution.width}×${metrics.resolution.height}` : '—'}</span></div>
            </div>
          </div>
          <div className="h-px bg-white/10" />
          <div className="flex min-h-[320px] flex-1 flex-col">
            <ChatPanel computerId={computer_id} computerName={computer?.name} onNewMessages={handleNewChatMessages} />
          </div>
          {ticket?.can_control && <div className="mt-auto space-y-2">
            <Button variant="secondary" className="w-full !bg-white/10 !text-white hover:!bg-white/15 !border-white/10" onClick={e => { viewerRef.current?.sendChord([0xffe3, 0xffe9, 0xffff]); setCtrlAltDel(true); setTimeout(() => setCtrlAltDel(false), 1200); e.currentTarget.blur() }}>
              <Keyboard className="h-4 w-4" /> Ctrl+Alt+Del {ctrlAltDel && <span className="text-emerald-400">✓</span>}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Ctrl+Alt+Del', keys: [0xffe3, 0xffe9, 0xffff] },
                { label: 'Ctrl+Shift+Esc', keys: [0xffe3, 0xffe1, 0xff1b] },
                { label: 'Ctrl+Alt+End', keys: [0xffe3, 0xffe9, 0xff57] },
                { label: 'Win', keys: [0xffeb] },
                { label: 'Win+L', keys: [0xffeb, 0x006c] },
                { label: 'Win+D', keys: [0xffeb, 0x0064] },
                { label: 'Win+E', keys: [0xffeb, 0x0065] },
                { label: 'Win+R', keys: [0xffeb, 0x0072] },
                { label: 'Win+X', keys: [0xffeb, 0x0078] },
                { label: 'Win+Tab', keys: [0xffeb, 0xff09] },
                { label: 'Alt+Tab', keys: [0xffe9, 0xff09] },
                { label: 'Alt+Shift+Tab', keys: [0xffe9, 0xffe1, 0xff09] },
                { label: 'Alt+F4', keys: [0xffe9, 0xffc1] },
                { label: 'Enter', keys: [0xff0d] },
                { label: 'Esc', keys: [0xff1b] },
                { label: 'PrintScreen', keys: [0xff61] },
              ].map(item => (
                <button key={item.label} type="button" onClick={e => { viewerRef.current?.sendChord(item.keys); e.currentTarget.blur() }}
                  className="rounded-lg border border-white/10 bg-white/5 px-2 py-2 text-[10px] font-semibold text-white/75 hover:bg-white/10 hover:text-white">
                  {item.label}
                </button>
              ))}
            </div>
            <button type="button" disabled={!remoteClipboard}
              title={remoteClipboard ? 'Записать последний скопированный с удалённого ПК текст в локальный буфер' : 'Сначала скопируйте текст на удалённом ПК (Ctrl+C), затем нажмите'}
              onClick={async e => {
                e.currentTarget.blur()
                const ok = await (viewerRef.current?.copyRemoteClipboard() ?? Promise.resolve(false))
                notify(ok ? 'Общий буфер скопирован локально' : 'Браузер запретил запись в буфер', ok ? 'success' : 'error', computer_id)
              }}
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/75 hover:bg-white/10 disabled:opacity-40">
              Скопировать общий буфер локально
            </button>
            {!remoteClipboard && <p className="text-[11px] leading-relaxed text-white/45">Буфер пуст: выделите текст на удалённом ПК и нажмите Ctrl+C — кнопка станет активной.</p>}
            <p className="text-[11px] leading-relaxed text-white/35">Ctrl+C на общем столе → буфер всех участников; Ctrl+V вставляет локальный буфер в общий стол. Для вставки локального текста есть одна кнопка — «Вставить текст» сверху в этой панели.</p>
            <p className="text-[11px] leading-relaxed text-white/35">Управление несколькими пользователями может конфликтовать. Координируйте действия.</p>
          </div>}
        </aside>
      </div>

      <Modal open={showHelp} onClose={() => setShowHelp(false)} title="Управление удалённым столом"
        description="Клавиатура и мышь работают внутри области экрана.">
        <ul className="space-y-3 text-sm text-ink-600">
          <li className="flex gap-2"><MousePointer2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Наведите курсор на экран и кликайте — ввод передаётся на Windows.</li>
          <li className="flex gap-2"><Keyboard className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Комбинации клавиш передаются напрямую. Для Ctrl+Alt+Del используйте кнопку в панели.</li>
          <li className="flex gap-2"><RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> При потере связи нажмите «Повторное подключение».</li>
          <li className="flex gap-2"><Users className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Если у вас режим просмотра — ввод заблокирован сервером.</li>
          <li className="flex gap-2"><FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Перетащите файл на экран или в чат — он попадёт в общий доступ и в диск RDP «Remote Workspace». Чтобы забрать файл из Windows, перетащите его в диск «Remote Workspace» — он скачается локально.</li>
          <li className="flex gap-2"><MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Чат в правой выезжающей панели (стрелка у правого края): сообщения и файлы видят только участники этого компьютера.</li>
        </ul>
      </Modal>

    </div>
  )
}
