const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('server', {
  status: () => ipcRenderer.invoke('status'),
  setPort: (port) => ipcRenderer.invoke('port', port),
  toggle: () => ipcRenderer.invoke('toggle'),
  copy: (i) => ipcRenderer.invoke('copy', i),
  open: (i, page) => ipcRenderer.invoke('open', i, page),
  setAdmin: (login, password) => ipcRenderer.invoke('admin', login, password),
});
