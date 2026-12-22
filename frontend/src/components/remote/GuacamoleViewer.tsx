import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { useGuacamole } from '@/hooks/useGuacamole'
import type { ConnectionTicket } from '@/types'
import type { RemoteViewerHandle, RemoteViewerProps } from './types'

// The hook tolerates a ticket that never connects (empty token) while the real
// one is still loading, exactly like the page did before the adapter split.
const EMPTY_TICKET: ConnectionTicket = {
  connection_ref: '', ws_url: '/ws/guac', token: '', mode: 'control',
  can_control: true, expires_in_seconds: 30,
}

/** Guacamole/VNC engine: the classic Remote Workspace transport. */
const GuacamoleViewer = forwardRef<RemoteViewerHandle, RemoteViewerProps>(function GuacamoleViewer(
  { ticket, canControl, onState, onRemoteClipboard, onMetrics }, ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const guac = useGuacamole({
    ticket: ticket || EMPTY_TICKET,
    container: containerRef,
    canControl,
    onState,
  })

  useImperativeHandle(ref, () => ({
    sendChord: keysyms => guac.sendChord(keysyms),
    pasteText: text => guac.pasteTextToRemote(text),
    copyRemoteClipboard: () => guac.copyRemoteClipboard(),
    sendFile: file => guac.sendFileToDrive(file),
  }), [guac])

  useEffect(() => { onRemoteClipboard(guac.remoteClipboard) }, [guac.remoteClipboard, onRemoteClipboard])
  useEffect(() => { onMetrics({ scale: guac.scale, resolution: guac.resolution }) }, [guac.scale, guac.resolution, onMetrics])

  return <div ref={containerRef} className="overflow-hidden rounded-lg shadow-2xl" />
})

export default GuacamoleViewer
