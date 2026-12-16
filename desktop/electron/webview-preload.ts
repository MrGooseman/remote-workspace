import { contextBridge, ipcRenderer } from 'electron'

/** Minimal API exposed ONLY to the embedded Remote Workspace webview. */
contextBridge.exposeInMainWorld('desktopApi', {
  setFullscreen: (value: boolean) => ipcRenderer.invoke('window:setFullscreen', !!value),
  notify: (kind: string, message: string) => ipcRenderer.invoke('host:notify', { kind, message: String(message) }),
})
