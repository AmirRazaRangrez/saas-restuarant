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
  openResetScreen: () => ipcRenderer.invoke('desktop:open-reset'),
  openLockScreen: () => ipcRenderer.invoke('desktop:open-lock'),
};

const electronApiBridge = {
  printSilent: (targetTitle) => ipcRenderer.send('print-silent', targetTitle),
  onPrintDone: (callback) => {
    ipcRenderer.removeAllListeners('print-done');
    ipcRenderer.on('print-done', (_event, result) => callback(result));
  },
  removePrintDoneListener: () => {
    ipcRenderer.removeAllListeners('print-done');
  },
};

const localPosDbBridge = {
  getPosContext: () => ipcRenderer.invoke('desktop:get-pos-context'),
  readDb: () => ipcRenderer.invoke('desktop:db-read'),
  writeDb: (snapshot) => ipcRenderer.invoke('desktop:db-write', snapshot),
  exportBackup: () => ipcRenderer.invoke('desktop:db-export-backup'),
  importBackup: () => ipcRenderer.invoke('desktop:db-import-backup'),
  syncWaiterCatalog: (payload) => ipcRenderer.invoke('desktop:waiter-sync', payload),
  pollWaiterRelay: () => ipcRenderer.invoke('desktop:waiter-poll'),
  updateWaiterRelayStatus: (payload) => ipcRenderer.invoke('desktop:waiter-update-status', payload),
  clearSettledWaiterRelay: (payload) => ipcRenderer.invoke('desktop:waiter-clear-settled', payload),
  syncPasswords: (payload) => ipcRenderer.invoke('desktop:sync-passwords', payload),
  onPasswordsSynced: (callback) => {
    ipcRenderer.removeAllListeners('passwords-synced-from-cloud');
    ipcRenderer.on('passwords-synced-from-cloud', (_event, payload) => callback(payload));
  },
};

contextBridge.exposeInMainWorld('petpoojaDesktop', desktopBridge);
contextBridge.exposeInMainWorld('dominalDesktop', desktopBridge);
contextBridge.exposeInMainWorld('electronAPI', electronApiBridge);
contextBridge.exposeInMainWorld('localPosDb', localPosDbBridge);
