const { contextBridge, ipcRenderer } = require('electron');

const desktopBridge = {
  getDefaults: () => ipcRenderer.invoke('desktop:get-defaults'),
  activateTerminal: (payload) => ipcRenderer.invoke('desktop:activate', payload),
  verifyAdminAndReset: (payload) => ipcRenderer.invoke('desktop:reset', payload),
  cancelReset: () => ipcRenderer.invoke('desktop:cancel-reset'),
  getLockContext: () => ipcRenderer.invoke('desktop:get-lock-context'),
  unlockOffline: (payload) => ipcRenderer.invoke('desktop:unlock-offline', payload),
  unlockOnline: (payload) => ipcRenderer.invoke('desktop:unlock-online', payload),
  checkOnlineStatus: () => ipcRenderer.invoke('desktop:check-online'),
  retryBoot: () => ipcRenderer.invoke('desktop:retry-boot'),
};

contextBridge.exposeInMainWorld('petpoojaDesktop', desktopBridge);
contextBridge.exposeInMainWorld('dominalDesktop', desktopBridge);
