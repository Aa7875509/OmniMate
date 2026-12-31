const { app, BrowserWindow, ipcMain, net } = require('electron')
const path = require('path')
const { streamChat } = require('./remoteLlm')
const { isAllowedNavigationUrl } = require('./security')

/**
 * 管理大模型设置小窗及其 IPC。所有设置 IPC 只接受该小窗发来的请求。
 * @param {object} options
 * @param {ReturnType<typeof import('./llmSettings').createLlmSettingsStore>} options.store
 * @param {boolean} options.isDev
 * @param {() => void} options.onChanged 底座配置变更后的回调
 */
function createLlmSettingsWindow({ store, isDev, onChanged }) {
  /** @type {BrowserWindow | null} */
  let win = null

  /** 打开设置小窗，已打开时直接聚焦。 */
  function open() {
    if (win) {
      win.focus()
      return
    }
    win = new BrowserWindow({
      width: 440,
      height: 620,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      autoHideMenuBar: true,
      title: '大模型设置',
      backgroundColor: '#fff8f3',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      if (!isAllowedNavigationUrl(url, isDev)) event.preventDefault()
    })
    win.on('page-title-updated', (event) => event.preventDefault())
    win.on('closed', () => {
      win = null
    })
    if (isDev) win.loadURL('http://127.0.0.1:5173/#/llm-settings')
    else {
      const root = app.isPackaged ? app.getAppPath() : path.join(__dirname, '..')
      win.loadFile(path.join(root, 'dist/index.html'), { hash: '/llm-settings' })
    }
  }

  function close() {
    if (win) win.close()
  }

  function handle(channel, fn) {
    ipcMain.handle(channel, async (event, form) => {
      if (!win || event.sender !== win.webContents) {
        return { ok: false, message: '请从设置窗口操作' }
      }
      try {
        return await fn(form)
      } catch (err) {
        console.error('[LLM Settings]', channel, (err && err.code) || 'failed')
        return { ok: false, message: '操作没有成功，请再试一次' }
      }
    })
  }

  handle('llm:get-settings', () => ({ ok: true, settings: store.getPublic() }))

  handle('llm:save-settings', (form) => {
    const res = store.save(form)
    if (!res.ok) return res
    onChanged()
    return { ok: true, settings: store.getPublic() }
  })

  handle('llm:clear-key', () => {
    const wasApi = store.getPublic().provider === 'api'
    store.clearKey()
    if (wasApi) onChanged()
    return { ok: true, settings: store.getPublic() }
  })

  handle('llm:test', async (form) => {
    const resolved = store.resolveApiConfig(form)
    if (!resolved.ok) return resolved
    const startedAt = Date.now()
    try {
      await streamChat({
        config: resolved.config,
        messages: [{ role: 'user', content: '请只回复一个字：好' }],
        fetchImpl: net.fetch.bind(net),
      })
      return { ok: true, latencyMs: Date.now() - startedAt }
    } catch (err) {
      return { ok: false, message: err.message }
    }
  })

  return { open, close }
}

module.exports = { createLlmSettingsWindow }
