const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('omni', {
  /**
   * @param {string} username
   * @param {string} password
   * @returns {Promise<{ ok: boolean, message?: string, username?: string }>}
   */
  login(username, password) {
    return ipcRenderer.invoke('auth:login', username, password)
  },
  /**
   * @param {string} username
   * @param {string} password
   * @returns {Promise<{ ok: boolean, message?: string, username?: string }>}
   */
  register(username, password) {
    return ipcRenderer.invoke('auth:register', username, password)
  }
})
