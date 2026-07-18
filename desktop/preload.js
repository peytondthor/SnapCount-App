const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapcount', {
  save: (data) => ipcRenderer.invoke('snapcount:save', data),
  load: () => ipcRenderer.invoke('snapcount:load'),
  backup: (data) => ipcRenderer.invoke('snapcount:backup', data),
  listBackups: () => ipcRenderer.invoke('snapcount:listBackups'),
  readBackup: (id) => ipcRenderer.invoke('snapcount:readBackup', id),
  exportCsv: (fname, csv) => ipcRenderer.invoke('snapcount:exportCsv', fname, csv),
  reveal: () => ipcRenderer.invoke('snapcount:reveal'),
});

// Relay a Hudl nav-key event (detected globally by the main process, even while
// Hudl has focus) into the page using the same postMessage contract the browser
// extension uses, so the app's own bridge code in the HTML doesn't need to know
// or care which wrapper it's running inside.
ipcRenderer.on('hudl-nav-key', (_evt, key) => {
  window.postMessage({ source: 'snapcount-hudl-bridge', type: 'navkey', key }, '*');
});
