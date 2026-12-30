const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { createAuth } = require('./auth')
const { createOmniClient } = require('./omniClient')

const isDev = process.env.OMNI_DEV === '1'

app.setName('OmniMate')

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    fullscreen: true,
    autoHideMenuBar: true,
    title: 'Omni Mate',
    backgroundColor: '#120d12',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    const devOk = isDev && url.startsWith('http://127.0.0.1:5173')
    const fileOk = url.startsWith('file:')
    if (!devOk && !fileOk) event.preventDefault()
  })

  if (isDev) {
    win.loadURL('http://127.0.0.1:5173')
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  const auth = createAuth(createOmniClient())
  ipcMain.handle('auth:login', (_event, username, password) => auth.login(username, password))
  ipcMain.handle('auth:register', (_event, username, password) => auth.register(username, password))
  createWindow()
})

app.on('window-all-closed', () => {
  app.quit()
})
