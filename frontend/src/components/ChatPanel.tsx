import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileText, Image as ImageIcon, MessageCircle, Paperclip, Send, Trash2, UploadCloud, X } from 'lucide-react'
import { chatApi, filesApi } from '@/services/endpoints'
import { useToast } from '@/context/ToastContext'
import { useAuth } from '@/context/AuthContext'
import { errorMessage, formatDate, formatTime, initials } from '@/utils/format'
import type { ChatMessage, SharedFile } from '@/types'

const POLL_MS = 5000
const MAX_RENDERED = 200

type TimelineItem =
  | { kind: 'text'; key: string; at: number; message: ChatMessage }
  | { kind: 'file'; key: string; at: number; file: SharedFile }

function timestamp(value?: string | null): number {
  if (!value) return 0
  const parsed = Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value) ? `${value}Z` : value)
  return Number.isNaN(parsed) ? 0 : parsed
}

function fileSize(bytes: number): string {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`
}

function isImageFile(file: SharedFile): boolean {
  if ((file.content_type || '').startsWith('image/')) return true
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name)
}

/** Rename clipboard images to a stable name before sending through the file bridge. */
function namedClipboardImage(blob: File, index: number): File {
  const subtype = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').toLowerCase()
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
  const name = `screen-${stamp}${index ? `-${index + 1}` : ''}.${subtype}`
  return new File([blob], name, { type: blob.type || 'image/png' })
}

/** Loads an image from the authenticated file bridge as an object URL. */
function ChatImage({ computerId, file, onOpen }: {
  computerId: number
  file: SharedFile
  onOpen: (url: string, name: string) => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    void (async () => {
      try {
        const res = await fetch(`/api/files/${encodeURIComponent(file.id)}/download?computer_id=${computerId}`, { credentials: 'include' })
        if (!res.ok) return
        const blob = await res.blob()
        objectUrl = URL.createObjectURL(blob)
        if (!cancelled) setUrl(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      } catch { /* keep the icon fallback */ }
    })()
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [computerId, file.id])

  if (!url) return <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-white/10 text-white/40"><ImageIcon className="h-5 w-5" /></div>
  return (
    <button type="button" onClick={() => onOpen(url, file.name)} title={`Открыть ${file.name}`} className="block overflow-hidden rounded-xl border border-white/10">
      <img src={url} alt={file.name} className="h-16 w-20 object-cover transition hover:brightness-110" />
    </button>
  )
}

function ChatPanel({ computerId, computerName, active = true, onNewMessages }: {
  computerId: number
  computerName?: string
  /** False for the aside instance while the modal chat is open (single poller). */
  active?: boolean
  /** Fired for genuinely new messages from other participants (not on initial load). */
  onNewMessages?: (info: { count: number; senderName?: string; maxId: number }) => void
}) {
  const { notify } = useToast()
  const { user } = useAuth()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [files, setFiles] = useState<SharedFile[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastIdRef = useRef(0)
  const pollCountRef = useRef(0)
  const loadSeqRef = useRef(0)
  const notifiedMaxIdRef = useRef<number | null>(null)
  const onNewMessagesRef = useRef(onNewMessages)
  onNewMessagesRef.current = onNewMessages

  // Notify the parent about new messages from other participants so it can
  // badge/toast while the panel is hidden. Initial load only sets the baseline.
  useEffect(() => {
    if (!messages.length) {
      if (notifiedMaxIdRef.current === null) notifiedMaxIdRef.current = 0
      return
    }
    const maxId = Math.max(...messages.map(m => m.id))
    if (notifiedMaxIdRef.current === null) {
      notifiedMaxIdRef.current = maxId
      return
    }
    if (maxId > notifiedMaxIdRef.current) {
      const fresh = messages.filter(m => m.id > notifiedMaxIdRef.current! && m.user_id !== user?.id)
      notifiedMaxIdRef.current = maxId
      if (fresh.length) {
        onNewMessagesRef.current?.({ count: fresh.length, senderName: fresh[fresh.length - 1].username || undefined, maxId })
      }
    }
  }, [messages, user?.id])

  const append = useCallback((incoming: ChatMessage[]) => {
    if (!incoming.length) return
    setMessages(prev => {
      const seen = new Set(prev.map(m => m.id))
      const next = [...prev, ...incoming.filter(m => !seen.has(m.id))]
        .sort((a, b) => a.id - b.id)
        .slice(-MAX_RENDERED)
      lastIdRef.current = next.length ? next[next.length - 1].id : lastIdRef.current
      return next
    })
  }, [])

  const load = useCallback(async (mode: 'initial' | 'poll' | 'resync' = 'poll') => {
    if (!active) return
    const seq = loadSeqRef.current
    try {
      const [chatResult, fileResult] = await Promise.all([
        chatApi.list(computerId, mode === 'poll' ? lastIdRef.current : 0),
        filesApi.list(computerId),
      ])
      if (seq !== loadSeqRef.current) return
      if (mode === 'poll') {
        append(chatResult.items)
      } else {
        // Full replace: also reflects deletions made by other participants.
        const items = chatResult.items.slice(-MAX_RENDERED)
        setMessages(items)
        lastIdRef.current = items.length ? items[items.length - 1].id : 0
      }
      setFiles(fileResult.items)
    } catch (err) {
      if (mode === 'initial') notify(errorMessage(err), 'error', computerId)
    } finally {
      if (mode === 'initial') setLoading(false)
    }
  }, [active, append, computerId, notify])

  useEffect(() => {
    loadSeqRef.current += 1
    lastIdRef.current = 0
    pollCountRef.current = 0
    setMessages([])
    setFiles([])
    setDraft('')
    setLoading(true)
    void load('initial')
  }, [active, computerId, load])

  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return
      pollCountRef.current += 1
      void load(pollCountRef.current % 10 === 0 ? 'resync' : 'poll')
    }, POLL_MS)
    return () => clearInterval(id)
  }, [load])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, files])

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...messages.map(message => ({ kind: 'text' as const, key: `text-${message.id}`, at: timestamp(message.created_at), message })),
      ...files.map(file => ({ kind: 'file' as const, key: `file-${file.id}`, at: timestamp(file.created_at), file })),
    ]
    return items.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key))
  }, [files, messages])

  const participants = useMemo(() => {
    const names = new Set<string>()
    messages.forEach(m => names.add(m.username))
    files.forEach(f => { if (f.actor_username) names.add(f.actor_username) })
    return Array.from(names)
  }, [files, messages])

  const send = async () => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    const seq = loadSeqRef.current
    try {
      const created = await chatApi.send(computerId, text)
      if (seq !== loadSeqRef.current) return
      append([created])
      setDraft('')
    } catch (err) { notify(errorMessage(err), 'error', computerId) }
    finally { setSending(false) }
  }

  const upload = async (list: FileList | File[]) => {
    const picked = Array.from(list)
    if (!picked.length) return
    setUploading(true)
    try {
      for (const file of picked) {
        await filesApi.upload(computerId, file)
        notify(`Файл «${file.name}» добавлен в чат`, 'success', computerId)
      }
      await load('resync')
    } catch (err) { notify(errorMessage(err), 'error', computerId) }
    finally { setUploading(false) }
  }

  // Paste images straight from the OS clipboard (Win+Shift+S, PrintScreen,
  // Ctrl+C in a viewer) with Ctrl+V in the message field - no extra button.
  // Plain text paste is left untouched.
  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const images = Array.from(event.clipboardData?.items || [])
      .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
      .map(item => item.getAsFile())
      .filter((file): file is File => !!file)
    if (!images.length) return
    event.preventDefault()
    void upload(images.map(namedClipboardImage))
  }

  const download = async (file: SharedFile) => {
    try {
      await filesApi.download(computerId, file.id, file.name)
      notify('Файл скопирован на этот ПК', 'success', computerId)
    } catch (err) { notify(errorMessage(err), 'error', computerId) }
  }

  const removeMessage = async (message: ChatMessage) => {
    try {
      await chatApi.remove(computerId, message.id)
      setMessages(prev => prev.filter(m => m.id !== message.id))
    } catch (err) { notify(errorMessage(err), 'error', computerId) }
  }

  const removeFile = async (file: SharedFile) => {
    try {
      await filesApi.remove(computerId, file.id)
      setFiles(prev => prev.filter(f => f.id !== file.id))
    } catch (err) { notify(errorMessage(err), 'error', computerId) }
  }

  const canDeleteMessage = (message: ChatMessage) => user?.role === 'admin' || message.user_id === user?.id
  const canDeleteFile = (file: SharedFile) => user?.role === 'admin' || file.actor_username === user?.username

  return (
    <section
      className={`relative flex min-h-0 flex-1 flex-col rounded-2xl border bg-[#171c28] text-white shadow-sm ${dragging ? 'border-emerald-400/70' : 'border-white/10'}`}
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={e => { if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
      onDrop={e => { e.preventDefault(); setDragging(false); void upload(e.dataTransfer.files) }}>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={e => { if (e.target.files) void upload(e.target.files); e.target.value = '' }}
      />

      <div className="flex items-center gap-2.5 border-b border-white/10 px-3 py-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-emerald-500 text-white shadow-soft">
          <MessageCircle className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-white/90">Чат{computerName ? ` · ${computerName}` : ''}</p>
          <p className="truncate text-[10px] text-white/45">
            {participants.length ? participants.join(', ') : 'Участники этого компьютера'}
          </p>
        </div>
        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-300">Общий стол</span>
      </div>

      <div ref={listRef} className="scroll-thin min-h-[140px] flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {loading ? <p className="text-[11px] text-white/45">Загрузка чата…</p>
          : timeline.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center text-white/40">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/5"><MessageCircle className="h-5 w-5" /></div>
              <p className="text-[11px] font-semibold text-white/60">Пока тихо</p>
              <p className="max-w-[210px] text-[10px] leading-relaxed">Напишите участникам, перетащите файл или вставьте картинку из буфера через Ctrl+V — всё появится в ленте.</p>
            </div>
          ) : timeline.map(item => {
            if (item.kind === 'file') {
              const file = item.file
              const mine = file.actor_username === user?.username
              return (
                <div key={item.key} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className="flex w-[92%] max-w-[320px] items-center gap-2.5 rounded-2xl rounded-br-md border border-white/10 bg-white/[0.07] px-3 py-2.5">
                    {isImageFile(file) ? (
                      <ChatImage computerId={computerId} file={file} onOpen={(url, name) => setLightbox({ url, name })} />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/20 text-brand-300"><FileText className="h-4 w-4" /></div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold text-white/90">{file.name}</p>
                      <p className="text-[9px] text-white/40">{fileSize(file.size)} · {file.actor_username || 'system'} · {formatDate(file.created_at)}</p>
                    </div>
                    <button type="button" onClick={() => void download(file)} className="shrink-0 rounded-lg bg-white/10 p-2 text-white/75 hover:bg-emerald-500/25 hover:text-emerald-200" title="Скачать на этот ПК">
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    {canDeleteFile(file) && (
                      <button type="button" onClick={() => void removeFile(file)} className="shrink-0 rounded-lg p-2 text-white/40 hover:bg-rose-500/20 hover:text-rose-300" title="Удалить файл">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )
            }

            const message = item.message
            const mine = message.user_id === user?.id
            return (
              <div key={item.key} className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold ${mine ? 'bg-emerald-500 text-white' : 'bg-white/15 text-white/80'}`}>
                  {initials(message.username)}
                </div>
                <div className={`max-w-[82%] rounded-2xl px-3 py-2 text-[11px] leading-snug shadow-sm ${mine ? 'rounded-br-md bg-gradient-to-br from-emerald-500 to-teal-600 text-white' : 'rounded-bl-md bg-white/10 text-white/90'}`}>
                  <div className="mb-1 flex items-center gap-2">
                    <span className="font-bold">{message.username}{mine ? ' · вы' : ''}</span>
                    <span className={`text-[9px] ${mine ? 'text-white/60' : 'text-white/40'}`}>{formatTime(message.created_at)}</span>
                    {canDeleteMessage(message) && (
                      <button type="button" onClick={() => void removeMessage(message)} className={`ml-auto ${mine ? 'text-white/50 hover:text-white' : 'text-white/35 hover:text-rose-300'}`} title="Удалить сообщение">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{message.message}</p>
                </div>
              </div>
            )
          })}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-400/80 bg-[#11151f]/85 text-emerald-200">
          <UploadCloud className="h-7 w-7" />
          <p className="text-xs font-bold">Отпустите файлы — они появятся в чате</p>
        </div>
      )}

      <form
        className="flex items-center gap-2 border-t border-white/10 p-2.5"
        onSubmit={e => { e.preventDefault(); void send() }}>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/75 transition hover:bg-white/20 hover:text-white disabled:opacity-40"
          title="Прикрепить файл"
          aria-label="Прикрепить файл">
          <Paperclip className="h-4 w-4" />
        </button>
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onPaste={handlePaste}
          maxLength={2000}
          placeholder="Сообщение или Ctrl+V с картинкой…"
          aria-label="Сообщение в чат"
          className="min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.07] px-3.5 py-2.5 text-xs text-white outline-none transition placeholder:text-white/35 focus:border-brand-400 focus:bg-white/10"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-emerald-500 text-white shadow-soft transition hover:brightness-110 disabled:opacity-35 disabled:shadow-none"
          aria-label="Отправить сообщение"
          title="Отправить">
          <Send className="h-4 w-4" />
        </button>
      </form>
      {uploading && <p className="px-3 pb-2 text-[10px] text-white/50">Загрузка файлов…</p>}

      {lightbox && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/85 p-6" onClick={() => setLightbox(null)}>
          <button type="button" onClick={() => setLightbox(null)} aria-label="Закрыть" className="absolute right-5 top-5 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"><X className="h-5 w-5" /></button>
          <img src={lightbox.url} alt={lightbox.name} className="max-h-[85vh] max-w-[92vw] rounded-xl object-contain shadow-2xl" onClick={e => e.stopPropagation()} />
          <p className="max-w-[92vw] truncate text-xs text-white/60">{lightbox.name}</p>
        </div>
      )}
    </section>
  )
}

export default memo(ChatPanel)
