const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipsense', {
  version: () => ipcRenderer.invoke('app:version'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (callback) =>
    ipcRenderer.on('update:status', (_event, status) => callback(status)),
});
