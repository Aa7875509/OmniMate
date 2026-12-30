const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('g1Api', {
  setIgnoreMouseEvents: (ignore) => ipcRenderer.invoke('g1:setIgnoreMouseEvents', Boolean(ignore)),
  report: (data) => ipcRenderer.invoke('g1:report', data),
});
