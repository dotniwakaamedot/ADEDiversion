import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('workspace', {
  folder: (revision: number, action: string, id?: string, value?: string) =>
    ipcRenderer.invoke('folder', revision, action, id, value),
  load: () => ipcRenderer.invoke('workspace:load'),
  projects: () => ipcRenderer.invoke('workspace:projects'),
  select: (action?: string, id?: string, name?: string) => ipcRenderer.invoke('workspace:select', action, id, name)
});

contextBridge.exposeInMainWorld('diversion', {
  status: () => ipcRenderer.invoke('diversion:status'),
  changes: () => ipcRenderer.invoke('diversion:changes'),
  diff: () => ipcRenderer.invoke('diversion:diff'),
  files: (page = 0) => ipcRenderer.invoke('diversion:files', page),
  fileDiff: (snapshot: string, entry: string) => ipcRenderer.invoke('diversion:file-diff', snapshot, entry)
});

contextBridge.exposeInMainWorld('terminal', {
  start: (cols: number, rows: number, revision: number) => ipcRenderer.invoke('terminal:start', cols, rows, revision),
  activate: (id: number) => ipcRenderer.invoke('terminal:activate', id),
  write: (id: number, data: string) => ipcRenderer.invoke('terminal:write', id, data),
  resize: (id: number, cols: number, rows: number) => ipcRenderer.invoke('terminal:resize', id, cols, rows),
  stop: (id: number) => ipcRenderer.invoke('terminal:stop', id),
  acknowledge: (id: number) => ipcRenderer.invoke('terminal:acknowledge', id),
  onEvent: (callback: (event: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, value: unknown) => callback(value);
    ipcRenderer.on('terminal:event', listener);
    return () => ipcRenderer.removeListener('terminal:event', listener);
  }
});
