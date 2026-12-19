const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  meta: () => ipcRenderer.invoke('meta'),
  disks: () => ipcRenderer.invoke('disks:list'),
  smart: (n) => ipcRenderer.invoke('smart:get', n),
  env: () => ipcRenderer.invoke('env:status'),
  run: (p) => ipcRenderer.invoke('tool:run', p),
  stop: () => ipcRenderer.invoke('tool:stop'),
  open: (u) => ipcRenderer.invoke('open', u),
  onOut: (cb) => ipcRenderer.on('tool:out', (_e, t) => cb(t)),
});
