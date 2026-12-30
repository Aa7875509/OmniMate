const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('g6Api', {
  sendFps: (fps) => ipcRenderer.send('g6:fps', fps),
});
