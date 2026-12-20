const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipsense', {
  state: () => ipcRenderer.invoke('app:state'),
  saveProfile: (changes) => ipcRenderer.invoke('profile:save', changes),
  chooseVideoDir: () => ipcRenderer.invoke('videos:choose'),
  openVideoDir: () => ipcRenderer.invoke('videos:open'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  autoInstallUpdate: () => ipcRenderer.invoke('update:auto-install'),
  onUpdateStatus: (callback) =>
    ipcRenderer.on('update:status', (_event, status) => callback(status)),
});
