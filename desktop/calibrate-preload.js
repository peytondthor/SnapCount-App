const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hudlCalibrate', {
  startCapture: (target) => ipcRenderer.invoke('hudl-calibrate:start-capture', target),
  save: (next, previous) => ipcRenderer.invoke('hudl-calibrate:save', { next, previous }),
  onResult: (cb) => ipcRenderer.on('hudl-capture-result', (_evt, data) => cb(data)),
});
