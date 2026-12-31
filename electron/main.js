const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  powerMonitor,
  safeStorage,
  screen,
  session,
  systemPreferences,
} = require('electron')
const crypto = require('crypto')
const path = require('path')
const { AiBridge } = require('./aiBridge')
const { createClickThroughController } = require('./clickThrough')
const { createLlmSettingsStore } = require('./llmSettings')
const { createLlmSettingsWindow } = require('./llmSettingsWindow')
const { createTimerManager } = require('./timerManager')
const { resolveModelPaths } = require('./modelConfig')
const { createModelStateStore, loadModelsManifest, verifyLocalModels } = require('./modelManifest')
const { BOSS_KEY_ACCELERATOR, createPttController, normalizeAccelerator } = require('./pttController')
const { isAllowedNavigationUrl } = require('./security')
const { loadOrCreateMasterKey } = require('./storage/crypto')
const { createDaughterStore, getDefaultHotkey } = require('./storage/daughterStore')
const { openMemoryDb } = require('./storage/memoryDb')
const { createTrayManager } = require('./trayManager')
const {
  ADOPT_WINDOW_SIZE,
  MODEL_MISSING_WINDOW_SIZE,
  SETTINGS_WINDOW_SIZE,
  computeDraggedBounds,
  getBottomRightBounds,
  getCenteredBounds,
  isPointInTopRightZone,
  resolveRestoredPetBounds,
} = require('./windowBounds')

const isDev = process.env.OMNI_DEV === '1'

/**
 * 打包后应用资源根目录；开发时仍是仓库根目录。
 * @returns {string}
 */
function getAppRoot() {
  return app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..')
}

/**
 * 打包后可在 Resources/models 放置模型目录；开发时不使用。
 * @returns {string | null}
 */
function getPackagedModelsDir() {
  return app.isPackaged ? process.resourcesPath : null
}

app.setName('OmniMate')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

/** @type {BrowserWindow | null} */
let mainWin = null
/** @type {BrowserWindow | null} */
let settingsWin = null
/** @type {ReturnType<typeof createLlmSettingsWindow> | null} */
let llmSettingsWindow = null
/** @type {AiBridge | null} */
let aiBridge = null
/** @type {ReturnType<typeof createDaughterStore> | null} */
let daughterStore = null
/** @type {{ masterKey: Buffer, encKey: Buffer, mode: string } | null} */
let keyring = null
/** @type {object | null} */
let activeProfile = null
/** @type {ReturnType<typeof openMemoryDb> | null} */
let memoryDb = null
/** @type {string | null} */
let currentSessionId = null
/** @type {{ startBounds: Electron.Rectangle, startCursor: Electron.Point } | null} */
let dragState = null
/** @type {NodeJS.Timeout | null} */
let firstGreetingTimer = null
/** @type {ReturnType<typeof createClickThroughController> | null} */
let clickThrough = null
/** @type {ReturnType<typeof createPttController> | null} */
let pttController = null
/** @type {ReturnType<typeof createTrayManager> | null} */
let trayManager = null
/** @type {ReturnType<typeof createLlmSettingsStore> | null} */
let llmStore = null
/** @type {object | null} */
let modelsManifest = null
/** @type {ReturnType<typeof createModelStateStore> | null} */
let modelStateStore = null
/** @type {ReturnType<typeof createTimerManager> | null} */
let timerManager = null
let quitConfirmed = false
/** @type {object | null} */
let lastModelVerification = null
let inModelMissingMode = false
let currentMainRoute = '/'
let petVisible = true
let shortcutStatus = {
  bossKeyRegistered: false,
  pttRegistered: false,
  pttAccelerator: null,
}
let lastAiStatusText = '准备中'

const BOSS_KEY_LABEL = process.platform === 'darwin' ? 'Cmd+Shift+H' : 'Ctrl+Shift+H'

function isTrustedLocalOrigin(url) {
  if (typeof url !== 'string' || !url) return false
  if (url.startsWith('file://') || url === 'null') return true
  if (isDev && url.startsWith('http://127.0.0.1:5173')) return true
  return false
}

function broadcast(channel, payload) {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send(channel, payload)
  }
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send(channel, payload)
  }
}

function loadRoute(win, hashPath = '/') {
  const cleanHash = hashPath.startsWith('/') ? hashPath : `/${hashPath}`
  if (win === mainWin) {
    currentMainRoute = cleanHash
  }
  if (isDev) {
    win.loadURL(`http://127.0.0.1:5173/#${cleanHash}`)
  } else {
    win.loadFile(path.join(getAppRoot(), 'dist/index.html'), { hash: cleanHash })
  }
}

async function runModelVerification({ forceRecheck = false } = {}) {
  if (!modelsManifest || !modelStateStore) return null
  const llmConfig = llmStore ? llmStore.getRuntime() : { provider: 'local' }
  const requireLocalLlm = llmConfig.provider !== 'api'
  const state = modelStateStore.load()
  const res = await verifyLocalModels({
    repoRoot: getAppRoot(),
    userDataDir: app.getPath('userData'),
    resourcesDir: getPackagedModelsDir(),
    customDir: state.customModelDir,
    requireLocalLlm,
    forceRecheck,
    stateStore: modelStateStore,
    manifest: modelsManifest,
  })
  if (memoryDb && activeProfile) {
    memoryDb.setSetting('models.customDir', res.customModelDir)
    memoryDb.setSetting('models.lastVerifiedAt', res.checkedAt)
  }
  lastModelVerification = res
  broadcast('models:verification', res)
  return res
}

function switchMainWindowToModelsMode() {
  if (!mainWin || mainWin.isDestroyed()) return
  inModelMissingMode = true
  const { workArea } = screen.getPrimaryDisplay()
  const bounds = getCenteredBounds(workArea, MODEL_MISSING_WINDOW_SIZE)
  mainWin.setAlwaysOnTop(false)
  mainWin.setResizable(true)
  mainWin.setBounds(bounds)
  mainWin.setResizable(false)
  if (clickThrough) clickThrough.setModalOpen(true)
  if (currentMainRoute !== '/models') {
    loadRoute(mainWin, '/models')
  }
  if (!mainWin.isVisible()) {
    mainWin.show()
    petVisible = true
  }
  refreshTray()
}

function leaveModelsModeIfNeeded() {
  if (!inModelMissingMode) return
  inModelMissingMode = false
  if (clickThrough) clickThrough.setModalOpen(false)
  if (!mainWin || mainWin.isDestroyed()) return
  if (activeProfile) {
    switchMainWindowToPetMode()
    loadRoute(mainWin, '/')
  } else {
    const { workArea } = screen.getPrimaryDisplay()
    const adoptBounds = getCenteredBounds(workArea, ADOPT_WINDOW_SIZE)
    mainWin.setAlwaysOnTop(false)
    mainWin.setResizable(true)
    mainWin.setBounds(adoptBounds)
    mainWin.setResizable(false)
    loadRoute(mainWin, '/adopt')
  }
  refreshTray()
}

function openActiveMemoryDb(profile) {
  if (memoryDb) {
    try {
      memoryDb.close()
    } catch {
      // ignore close error
    }
    memoryDb = null
  }
  if (!profile || !daughterStore || !keyring) {
    currentSessionId = null
    return null
  }
  const paths = daughterStore.getDaughterPaths(profile.daughterId)
  memoryDb = openMemoryDb({ dbPath: paths.dbPath, encKey: keyring.encKey })
  currentSessionId = crypto.randomUUID()
  return memoryDb
}

function getActivePersona() {
  if (!activeProfile) return undefined
  return { name: activeProfile.name, ownerTitle: activeProfile.ownerTitle }
}

function applyPetWindowBehavior(win) {
  if (!win || win.isDestroyed()) return
  win.setAlwaysOnTop(true, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    if (typeof win.setFullScreenable === 'function') {
      win.setFullScreenable(false)
    }
  }
}

function getPetInitialBounds() {
  const primaryWorkArea = screen.getPrimaryDisplay().workArea
  const allWorkAreas = screen.getAllDisplays().map((d) => d.workArea)
  const savedPos = memoryDb ? memoryDb.getSetting('window.petPosition', null) : null
  return resolveRestoredPetBounds(savedPos, allWorkAreas, primaryWorkArea)
}

function savePetPositionFromWindow() {
  if (!activeProfile || !memoryDb || !mainWin || mainWin.isDestroyed()) return
  const bounds = mainWin.getBounds()
  memoryDb.setSetting('window.petPosition', { x: bounds.x, y: bounds.y })
}

function ensurePetBoundsVisible() {
  if (!activeProfile || !mainWin || mainWin.isDestroyed()) return
  const current = mainWin.getBounds()
  const primaryWorkArea = screen.getPrimaryDisplay().workArea
  const allWorkAreas = screen.getAllDisplays().map((d) => d.workArea)
  const resolved = resolveRestoredPetBounds({ x: current.x, y: current.y }, allWorkAreas, primaryWorkArea)
  if (
    resolved.x !== current.x ||
    resolved.y !== current.y ||
    resolved.width !== current.width ||
    resolved.height !== current.height
  ) {
    mainWin.setBounds(resolved)
    if (memoryDb) {
      memoryDb.setSetting('window.petPosition', { x: resolved.x, y: resolved.y })
    }
  }
}

function resetPetPositionToBottomRight() {
  if (!mainWin || mainWin.isDestroyed()) return
  const { workArea } = screen.getPrimaryDisplay()
  const bounds = getBottomRightBounds(workArea)
  mainWin.setBounds(bounds)
  if (memoryDb && activeProfile) {
    memoryDb.setSetting('window.petPosition', { x: bounds.x, y: bounds.y })
  }
}

function getTrayState() {
  return {
    daughterName: activeProfile ? activeProfile.name : '小糯米',
    adopted: Boolean(activeProfile),
    visible: petVisible,
    inputMode: activeProfile ? activeProfile.inputMode || 'vad' : 'vad',
    hotkey: activeProfile ? activeProfile.hotkey || getDefaultHotkey() : getDefaultHotkey(),
    aiStatusText: lastAiStatusText,
    pttActive: Boolean(pttController && pttController.isActive()),
    bossKeyLabel: BOSS_KEY_LABEL,
  }
}

function refreshTray() {
  if (trayManager) trayManager.refresh()
}

function togglePetVisibility(forceShow) {
  if (!mainWin || mainWin.isDestroyed()) return { ok: false }
  if (!activeProfile) {
    mainWin.show()
    mainWin.focus()
    petVisible = true
    refreshTray()
    return { ok: true, visible: true }
  }

  const nextVisible = typeof forceShow === 'boolean' ? forceShow : !petVisible
  if (nextVisible) {
    ensurePetBoundsVisible()
    mainWin.show()
    petVisible = true
    broadcast('ui:window-visibility', { visible: true })
  } else {
    if (pttController && pttController.isActive()) {
      pttController.cancel('hidden')
    }
    petVisible = false
    broadcast('ui:window-visibility', { visible: false })
    mainWin.hide()
  }
  refreshTray()
  return { ok: true, visible: petVisible }
}

function syncGlobalShortcuts() {
  globalShortcut.unregisterAll()
  const nextStatus = {
    bossKeyRegistered: false,
    pttRegistered: false,
    pttAccelerator: null,
  }

  if (activeProfile) {
    try {
      nextStatus.bossKeyRegistered = globalShortcut.register(BOSS_KEY_ACCELERATOR, () => {
        togglePetVisibility()
      })
    } catch {
      nextStatus.bossKeyRegistered = false
    }

    if (activeProfile.inputMode === 'ptt') {
      const accel = normalizeAccelerator(activeProfile.hotkey || getDefaultHotkey())
      nextStatus.pttAccelerator = accel
      if (accel && accel !== BOSS_KEY_ACCELERATOR) {
        try {
          nextStatus.pttRegistered = globalShortcut.register(accel, () => {
            if (!petVisible) {
              togglePetVisibility(true)
            }
            if (pttController) {
              pttController.toggleFromGlobalShortcut()
            }
          })
        } catch {
          nextStatus.pttRegistered = false
        }
      }
    }
  }

  shortcutStatus = nextStatus
  refreshTray()
  return nextStatus
}

function applyVoiceMode(mode) {
  if (!daughterStore || !activeProfile) {
    return { ok: false, message: '尚未完成领养' }
  }
  const cleanMode = String(mode || '')
  const res = daughterStore.updateActiveProfile({ inputMode: cleanMode })
  if (!res.ok) return res

  activeProfile = res.profile
  if (aiBridge) aiBridge.setSilent(activeProfile.inputMode === 'muted')
  if (activeProfile.inputMode !== 'ptt' && pttController && pttController.isActive()) {
    pttController.cancel('mode-changed')
  }
  const shortcuts = syncGlobalShortcuts()
  broadcast('daughter:updated', activeProfile)
  refreshTray()
  return { ok: true, profile: activeProfile, shortcuts }
}

function switchMainWindowToPetMode() {
  if (!mainWin || mainWin.isDestroyed()) return
  const petBounds = getPetInitialBounds()
  mainWin.setResizable(true)
  mainWin.setBounds(petBounds)
  mainWin.setResizable(false)
  applyPetWindowBehavior(mainWin)
  if (clickThrough) clickThrough.setAdopted(true)
  petVisible = true
  syncGlobalShortcuts()
  refreshTray()
}

function createWindow({ adopted, modelsOk = true }) {
  const { workArea } = screen.getPrimaryDisplay()
  inModelMissingMode = !modelsOk
  const bounds = !modelsOk
    ? getCenteredBounds(workArea, MODEL_MISSING_WINDOW_SIZE)
    : adopted
      ? getPetInitialBounds()
      : getCenteredBounds(workArea, ADOPT_WINDOW_SIZE)

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    alwaysOnTop: Boolean(adopted && modelsOk),
    fullscreen: false,
    autoHideMenuBar: true,
    title: 'Omni Mate',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  mainWin = win
  if (adopted && modelsOk) {
    applyPetWindowBehavior(win)
  }
  if (clickThrough) {
    clickThrough.setAdopted(Boolean(adopted))
    clickThrough.setModalOpen(!modelsOk)
    clickThrough.forceSync()
  }

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigationUrl(url, isDev)) event.preventDefault()
  })

  loadRoute(win, !modelsOk ? '/models' : adopted ? '/' : '/adopt')

  let lastCornerHover = false
  let hoverTimer = null

  function stopHoverPolling() {
    if (hoverTimer) {
      clearInterval(hoverTimer)
      hoverTimer = null
    }
    if (lastCornerHover) {
      lastCornerHover = false
      if (!win.isDestroyed()) {
        win.webContents.send('ui:corner-hover', false)
      }
    }
  }

  function startHoverPolling() {
    if (hoverTimer || win.isDestroyed() || !win.isVisible()) return
    hoverTimer = setInterval(() => {
      if (win.isDestroyed() || !win.isVisible()) {
        stopHoverPolling()
        return
      }
      if (!activeProfile || inModelMissingMode) {
        if (lastCornerHover) {
          lastCornerHover = false
          win.webContents.send('ui:corner-hover', false)
        }
        return
      }
      const hovered = isPointInTopRightZone(screen.getCursorScreenPoint(), win.getBounds())
      if (hovered !== lastCornerHover) {
        lastCornerHover = hovered
        win.webContents.send('ui:corner-hover', hovered)
      }
    }, 140)
  }

  win.on('show', startHoverPolling)
  win.on('restore', startHoverPolling)
  win.on('hide', stopHoverPolling)
  win.on('minimize', stopHoverPolling)
  startHoverPolling()

  win.on('closed', () => {
    stopHoverPolling()
    dragState = null
    if (mainWin === win) mainWin = null
    if (llmSettingsWindow) llmSettingsWindow.close()
  })
}

function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore()
    settingsWin.focus()
    return { ok: true }
  }

  const { workArea } = screen.getPrimaryDisplay()
  const bounds = getCenteredBounds(workArea, SETTINGS_WINDOW_SIZE)
  const daughterName = activeProfile ? activeProfile.name : '小糯米'

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 440,
    minHeight: 460,
    frame: true,
    transparent: false,
    alwaysOnTop: false,
    resizable: true,
    autoHideMenuBar: true,
    title: `${daughterName} · 档案与聊天记录`,
    backgroundColor: '#fff8f3',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  settingsWin = win
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigationUrl(url, isDev)) event.preventDefault()
  })

  loadRoute(win, '/settings')

  win.on('closed', () => {
    if (settingsWin === win) settingsWin = null
  })
  return { ok: true }
}

function registerMediaPermissions() {
  const ses = session.defaultSession
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission !== 'media') return false
    const origin = requestingOrigin || (webContents ? webContents.getURL() : '')
    return isTrustedLocalOrigin(origin)
  })
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (permission !== 'media') {
      callback(false)
      return
    }
    const origin = (details && details.requestingUrl) || (webContents ? webContents.getURL() : '')
    callback(isTrustedLocalOrigin(origin))
  })
}

function confirmQuitIfTimersActive() {
  if (quitConfirmed || !timerManager) return true
  const count = timerManager.getActiveCount()
  if (count <= 0 || process.env.OMNI_SKIP_QUIT_CONFIRM === '1') {
    quitConfirmed = true
    return true
  }
  const choice = dialog.showMessageBoxSync(mainWin && !mainWin.isDestroyed() ? mainWin : undefined, {
    type: 'warning',
    buttons: ['取消', '仍然退出'],
    defaultId: 0,
    cancelId: 0,
    title: '确认退出 Omni Mate',
    message: `还有 ${count} 个倒计时正在进行`,
    detail: '关掉应用后这些倒计时将会失效，确定要现在退出吗？',
  })
  if (choice === 1) {
    quitConfirmed = true
    return true
  }
  return false
}

function requestAppQuit() {
  if (!confirmQuitIfTimersActive()) return false
  app.quit()
  return true
}

function handleSystemPowerResume() {
  if (timerManager) timerManager.handleSystemResume()
}

function registerIpc() {
  ipcMain.handle('app:quit', () => {
    requestAppQuit()
  })

  ipcMain.handle('app:get-bootstrap-state', () => {
    return {
      status: activeProfile ? 'ready' : 'unadopted',
      daughter: activeProfile,
      ai: aiBridge ? aiBridge.getStatus() : { status: 'booting', missing: [] },
      keyringMode: keyring ? keyring.mode : 'unavailable',
      defaultHotkey: getDefaultHotkey(),
      shortcuts: shortcutStatus,
      bossKey: BOSS_KEY_ACCELERATOR,
      bossKeyLabel: BOSS_KEY_LABEL,
      modelsOk: lastModelVerification ? Boolean(lastModelVerification.ok) : !inModelMissingMode,
      modelVerification: lastModelVerification,
      openSourceNotices: modelsManifest && Array.isArray(modelsManifest.openSourceNotices) ? modelsManifest.openSourceNotices : [],
    }
  })

  ipcMain.handle('daughter:adopt', (_event, payload) => {
    if (!daughterStore) return { ok: false, message: '本地存储未初始化' }
    if (activeProfile) {
      return { ok: true, profile: activeProfile }
    }
    const aiInfo = aiBridge ? aiBridge.getStatus() : null
    const modelProfile = (aiInfo && aiInfo.tier) || 'recommended'
    const res = daughterStore.adoptDaughter(payload, { modelProfile })
    if (!res.ok) return res

    activeProfile = res.profile
    openActiveMemoryDb(activeProfile)

    if (aiBridge) {
      aiBridge.setGreetOnReady(false)
      aiBridge.setSilent(activeProfile.inputMode === 'muted')
      aiBridge.configureSession({
        persona: getActivePersona(),
        initialHistory: [],
        resetHistory: true,
      })
    }

    switchMainWindowToPetMode()
    currentMainRoute = '/'
    broadcast('daughter:updated', activeProfile)

    if (aiBridge && activeProfile.inputMode !== 'muted') {
      if (firstGreetingTimer) clearTimeout(firstGreetingTimer)
      firstGreetingTimer = setTimeout(() => {
        firstGreetingTimer = null
        if (aiBridge && activeProfile) {
          aiBridge.speakGreeting('first-meeting', 'happy')
        }
      }, 350)
    }

    return { ok: true, profile: activeProfile }
  })

  ipcMain.handle('daughter:update-profile', (_event, patch) => {
    if (!daughterStore) return { ok: false, message: '本地存储未初始化' }
    const res = daughterStore.updateActiveProfile(patch)
    if (!res.ok) return res

    activeProfile = res.profile
    if (aiBridge) {
      aiBridge.setSilent(activeProfile.inputMode === 'muted')
      aiBridge.configureSession({
        persona: getActivePersona(),
        resetHistory: false,
      })
    }
    if (activeProfile.inputMode !== 'ptt' && pttController && pttController.isActive()) {
      pttController.cancel('mode-changed')
    }
    const shortcuts = syncGlobalShortcuts()
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.setTitle(`${activeProfile.name} · 档案与聊天记录`)
    }
    broadcast('daughter:updated', activeProfile)
    refreshTray()
    return { ok: true, profile: activeProfile, shortcuts }
  })

  ipcMain.handle('daughter:preview-voice', (_event, payload) => {
    if (!aiBridge) return { ok: false, message: '语音引擎尚未启动' }
    return aiBridge.previewVoice(payload)
  })

  ipcMain.handle('history:list-recent', (_event, limit) => {
    if (!activeProfile || !memoryDb) {
      return { ok: true, items: [], total: 0 }
    }
    return {
      ok: true,
      items: memoryDb.listRecentConversations(activeProfile.daughterId, limit),
      total: memoryDb.countConversations(activeProfile.daughterId),
    }
  })

  ipcMain.handle('history:clear-all', () => {
    if (!activeProfile || !memoryDb) {
      return { ok: true, deleted: 0 }
    }
    const result = memoryDb.clearConversations(activeProfile.daughterId)
    if (aiBridge) aiBridge.clearHistory()
    broadcast('history:updated', { daughterId: activeProfile.daughterId })
    return { ok: true, deleted: result.deleted }
  })

  ipcMain.handle('window:open-settings', () => {
    return openSettingsWindow()
  })

  ipcMain.handle('window:open-llm-settings', () => {
    if (llmSettingsWindow) llmSettingsWindow.open()
    return { ok: true }
  })

  ipcMain.handle('models:get-verification', async () => {
    if (lastModelVerification) {
      return { ok: true, verification: lastModelVerification }
    }
    const res = await runModelVerification({ forceRecheck: false })
    return { ok: true, verification: res }
  })

  ipcMain.handle('models:select-directory', async () => {
    if (!modelStateStore) return { ok: false, message: '模型状态存储未初始化' }
    const parentWin =
      (settingsWin && !settingsWin.isDestroyed() && settingsWin.isFocused() && settingsWin) ||
      (mainWin && !mainWin.isDestroyed() ? mainWin : undefined)
    const picked = await dialog.showOpenDialog(parentWin, {
      title: '选择 Omni Mate 本地模型文件夹',
      properties: ['openDirectory'],
    })
    if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
      return { ok: false, canceled: true }
    }
    modelStateStore.setCustomModelDir(picked.filePaths[0])
    const verification = await runModelVerification({ forceRecheck: false })
    if (verification && verification.ok) {
      leaveModelsModeIfNeeded()
      if (aiBridge) aiBridge.reload()
    } else {
      switchMainWindowToModelsMode()
    }
    return { ok: true, verification }
  })

  ipcMain.handle('models:recheck', async (_event, opts = {}) => {
    const verification = await runModelVerification({ forceRecheck: Boolean(opts && opts.force) })
    if (verification && verification.ok) {
      leaveModelsModeIfNeeded()
      if (aiBridge && aiBridge.getStatus().status === 'missing-models') {
        aiBridge.reload()
      }
    } else {
      switchMainWindowToModelsMode()
    }
    return { ok: true, verification }
  })

  ipcMain.handle('models:reset-directory', async () => {
    if (!modelStateStore) return { ok: false, message: '模型状态存储未初始化' }
    modelStateStore.setCustomModelDir(null)
    const verification = await runModelVerification({ forceRecheck: false })
    if (verification && verification.ok) {
      leaveModelsModeIfNeeded()
      if (aiBridge) aiBridge.reload()
    } else {
      switchMainWindowToModelsMode()
    }
    return { ok: true, verification }
  })

  ipcMain.on('window:set-ignore-mouse-events', (_event, ignore) => {
    if (clickThrough) {
      clickThrough.setIgnoreRequested(Boolean(ignore))
    }
  })

  ipcMain.on('window:set-modal-open', (_event, open) => {
    if (clickThrough) {
      clickThrough.setModalOpen(Boolean(open))
    }
  })

  ipcMain.handle('window:toggle-visibility', () => {
    return togglePetVisibility()
  })

  ipcMain.handle('voice:set-mode', (_event, mode) => {
    return applyVoiceMode(mode)
  })

  ipcMain.handle('voice:start-ptt', () => {
    if (!activeProfile) return { ok: false, message: '尚未完成领养' }
    if (!pttController) return { ok: false, message: '语音控制器未就绪' }
    const aiInfo = aiBridge ? aiBridge.getStatus() : null
    if (!aiInfo || aiInfo.status !== 'ready') {
      return { ok: false, message: `${activeProfile.name}还在唤醒中，稍等一下呀` }
    }
    return pttController.start({ mode: 'hold' })
  })

  ipcMain.handle('voice:stop-ptt', () => {
    if (!pttController) return { ok: false }
    return pttController.stop()
  })

  ipcMain.handle('voice:cancel-ptt', () => {
    if (!pttController) return { ok: false }
    return pttController.cancel('user-cancel')
  })

  ipcMain.handle('ai:get-status', () => {
    return aiBridge ? aiBridge.getStatus() : { status: 'booting', missing: [] }
  })

  ipcMain.handle('ai:request-mic-permission', async () => {
    if (process.platform === 'darwin') {
      const current = systemPreferences.getMediaAccessStatus('microphone')
      if (current === 'granted') return { granted: true, status: current }
      const granted = await systemPreferences.askForMediaAccess('microphone')
      return { granted, status: systemPreferences.getMediaAccessStatus('microphone') }
    }
    return { granted: true, status: 'granted' }
  })

  ipcMain.on('ai:send-audio-chunk', (_event, chunk) => {
    if (!aiBridge) return
    if (chunk instanceof Uint8Array && chunk.byteLength > 0 && chunk.byteLength <= 65536) {
      aiBridge.sendAudioChunk(chunk)
    } else if (chunk instanceof ArrayBuffer && chunk.byteLength > 0 && chunk.byteLength <= 65536) {
      aiBridge.sendAudioChunk(new Uint8Array(chunk))
    }
  })

  ipcMain.handle('ai:send-text', (_event, text) => {
    if (!aiBridge || typeof text !== 'string') return { ok: false, message: '无效输入' }
    return aiBridge.sendText(text)
  })

  ipcMain.handle('ai:interrupt', () => {
    return aiBridge ? aiBridge.interrupt() : { ok: false }
  })

  ipcMain.on('ai:playback-finished', () => {
    if (aiBridge) aiBridge.notifyPlaybackFinished()
  })

  ipcMain.on('window:drag-start', () => {
    if (!mainWin || mainWin.isDestroyed()) return
    if (clickThrough) clickThrough.setDragging(true)
    dragState = {
      startBounds: mainWin.getBounds(),
      startCursor: screen.getCursorScreenPoint(),
    }
  })

  ipcMain.on('window:drag-move', () => {
    if (!mainWin || mainWin.isDestroyed() || !dragState) return
    const next = computeDraggedBounds(
      dragState.startBounds,
      dragState.startCursor,
      screen.getCursorScreenPoint()
    )
    mainWin.setBounds(next)
  })

  ipcMain.on('window:drag-end', () => {
    dragState = null
    if (clickThrough) clickThrough.setDragging(false)
    savePetPositionFromWindow()
  })

  ipcMain.handle('window:show-context-menu', (_event, opts = {}) => {
    if (!mainWin || mainWin.isDestroyed()) return
    const daughterName = activeProfile ? activeProfile.name : '小糯米'
    const currentMode = activeProfile ? activeProfile.inputMode || 'vad' : 'vad'
    const hotkey = activeProfile ? activeProfile.hotkey || getDefaultHotkey() : getDefaultHotkey()
    const statusText = typeof opts.aiStatusText === 'string' && opts.aiStatusText
      ? opts.aiStatusText.slice(0, 48)
      : lastAiStatusText
    lastAiStatusText = statusText

    const menu = Menu.buildFromTemplate([
      { label: `${daughterName}语音：${statusText}`, enabled: false },
      { type: 'separator' },
      {
        label: `${petVisible ? '隐藏' : '显示'}${daughterName} (${BOSS_KEY_LABEL})`,
        click: () => togglePetVisibility(),
      },
      {
        label: '语音模式',
        submenu: [
          {
            label: `按住说话 (PTT · ${hotkey})`,
            type: 'radio',
            checked: currentMode === 'ptt',
            click: () => applyVoiceMode('ptt'),
          },
          {
            label: '持续监听 (VAD)',
            type: 'radio',
            checked: currentMode === 'vad',
            click: () => applyVoiceMode('vad'),
          },
          {
            label: '仅文字 / 静音',
            type: 'radio',
            checked: currentMode === 'muted',
            click: () => applyVoiceMode('muted'),
          },
        ],
      },
      {
        label: `打字跟${daughterName}聊...`,
        accelerator: 'CmdOrCtrl+K',
        click: () => {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('ui:action', 'toggle-text-input')
          }
        },
      },
      {
        label: '打断说话 (Esc)',
        click: () => {
          if (pttController && pttController.isActive()) {
            pttController.cancel('user-cancel')
          }
          if (aiBridge) aiBridge.interrupt()
        },
      },
      { type: 'separator' },
      {
        label: '档案与聊天记录...',
        click: () => {
          openSettingsWindow()
        },
      },
      {
        label: '大模型设置...',
        click: () => {
          if (llmSettingsWindow) llmSettingsWindow.open()
        },
      },
      {
        label: '重置位置回右下角',
        click: () => {
          resetPetPositionToBottomRight()
        },
      },
      { type: 'separator' },
      {
        label: '退出 Omni Mate',
        click: () => requestAppQuit(),
      },
    ])
    menu.popup({ window: mainWin })
  })
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData')
  daughterStore = createDaughterStore({ userDataDir })
  keyring = loadOrCreateMasterKey({
    rootDir: daughterStore.rootDir,
    safeStorage,
    allowInsecureFallback: true,
  })
  activeProfile = daughterStore.loadActiveProfile()
  if (activeProfile) {
    openActiveMemoryDb(activeProfile)
  }

  clickThrough = createClickThroughController({
    adopted: Boolean(activeProfile),
    onApply: (ignore) => {
      if (!mainWin || mainWin.isDestroyed()) return
      if (ignore) {
        mainWin.setIgnoreMouseEvents(true, { forward: true })
      } else {
        mainWin.setIgnoreMouseEvents(false)
      }
    },
  })

  pttController = createPttController({
    onStart: ({ mode }) => {
      if (!aiBridge) {
        pttController.cancel('not-ready-silent')
        broadcast('voice:ptt-state', { active: false, reason: 'not-ready', message: '语音引擎尚未启动' })
        return
      }
      const res = aiBridge.startPtt()
      if (!res || !res.ok) {
        pttController.cancel('not-ready-silent')
        broadcast('voice:ptt-state', {
          active: false,
          reason: 'not-ready',
          message: (res && res.message) || '语音引擎还在准备中',
        })
        return
      }
      broadcast('voice:ptt-state', {
        active: true,
        mode,
        hotkey: activeProfile ? activeProfile.hotkey || getDefaultHotkey() : getDefaultHotkey(),
      })
      refreshTray()
    },
    onCommit: ({ reason, durationMs }) => {
      if (aiBridge) aiBridge.stopPtt({ discardTooShort: false, reason })
      broadcast('voice:ptt-state', { active: false, reason, durationMs })
      refreshTray()
    },
    onDiscard: ({ reason, durationMs }) => {
      if (aiBridge) aiBridge.stopPtt({ discardTooShort: true, reason })
      broadcast('voice:ptt-state', { active: false, reason: 'too-short', durationMs })
      refreshTray()
    },
    onCancel: ({ reason }) => {
      if (reason === 'not-ready-silent') return
      if (reason !== 'max-duration' && aiBridge) {
        aiBridge.cancelPtt()
      }
      broadcast('voice:ptt-state', { active: false, reason })
      refreshTray()
    },
  })

  const repoRoot = getAppRoot()
  modelsManifest = loadModelsManifest(repoRoot)
  modelStateStore = createModelStateStore({ rootDir: daughterStore.rootDir })
  llmStore = createLlmSettingsStore({
    filePath: path.join(app.getPath('userData'), 'OmniMate', 'llm-settings.json'),
    safeStorage,
  })
  const initialLlmConfig = llmStore.getRuntime()
  const initialState = modelStateStore.load()
  const quickCheck = resolveModelPaths({
    customDir: initialState.customModelDir,
    repoRoot,
    userDataDir,
    resourcesDir: getPackagedModelsDir(),
    requireLocalLlm: initialLlmConfig.provider !== 'api',
  })

  registerMediaPermissions()
  registerIpc()
  createWindow({ adopted: Boolean(activeProfile), modelsOk: quickCheck.ok })

  screen.on('display-removed', ensurePetBoundsVisible)
  screen.on('display-metrics-changed', ensurePetBoundsVisible)

  trayManager = createTrayManager({
    Tray,
    Menu,
    nativeImage,
    repoRoot,
    platform: process.platform,
    getState: getTrayState,
    actions: {
      toggleVisibility: () => togglePetVisibility(),
      setVoiceMode: (mode) => applyVoiceMode(mode),
      openTextInput: () => {
        if (!petVisible) togglePetVisibility(true)
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.focus()
          mainWin.webContents.send('ui:action', 'toggle-text-input')
        }
      },
      interruptSpeech: () => {
        if (pttController && pttController.isActive()) {
          pttController.cancel('user-cancel')
        }
        if (aiBridge) aiBridge.interrupt()
      },
      openSettings: () => openSettingsWindow(),
      openLlmSettings: () => {
        if (llmSettingsWindow) llmSettingsWindow.open()
      },
      resetPosition: () => resetPetPositionToBottomRight(),
      quit: () => requestAppQuit(),
    },
  })

  syncGlobalShortcuts()

  timerManager = createTimerManager({
    isBusy: () => Boolean(aiBridge && aiBridge.isBusy()),
    isSilent: () => Boolean(activeProfile && activeProfile.inputMode === 'muted'),
    isWorkerReady: () => Boolean(aiBridge && aiBridge.getStatus().status === 'ready'),
    onNotify: (due) => {
      try {
        if (Notification && typeof Notification.isSupported === 'function' && Notification.isSupported()) {
          const title = `${activeProfile ? activeProfile.name : '小糯米'}提醒你`
          new Notification({ title, body: due.spoken }).show()
        }
      } catch {
        // 系统通知不可用时仍继续气泡与语音提醒
      }
    },
    onSpeakDue: (due) => {
      if (aiBridge) {
        aiBridge.speakDirect(due.spoken, due.emotion, { kind: 'timer', recordHistory: true, silent: false })
      }
    },
    onBubbleFallback: (due) => {
      if (!aiBridge) return
      const silentMode = Boolean(activeProfile && activeProfile.inputMode === 'muted')
      if (silentMode && aiBridge.getStatus().status === 'ready') {
        aiBridge.speakDirect(due.spoken, due.emotion, { kind: 'timer', recordHistory: true, silent: true })
        return
      }
      aiBridge.emitBubbleFallback({ text: due.spoken, emotion: due.emotion, motion: due.motion })
    },
  })
  powerMonitor.on('resume', handleSystemPowerResume)

  llmSettingsWindow = createLlmSettingsWindow({
    store: llmStore,
    isDev,
    onChanged: () => {
      if (aiBridge) aiBridge.reload()
    },
  })

  aiBridge = new AiBridge({
    getLlmConfig: () => llmStore.getRuntime(),
    verifyModels: () => runModelVerification({ forceRecheck: false }),
    onVerification: (verification) => {
      if (verification && !verification.ok) {
        switchMainWindowToModelsMode()
      } else if (verification && verification.ok) {
        leaveModelsModeIfNeeded()
      }
      refreshTray()
    },
    getWindow: () => mainWin,
    repoRoot,
    userDataDir,
    resourcesDir: getPackagedModelsDir(),
    greetOnReady: Boolean(activeProfile && activeProfile.inputMode !== 'muted'),
    silent: Boolean(activeProfile && activeProfile.inputMode === 'muted'),
    persona: getActivePersona(),
    getInitialHistory: () => {
      if (!activeProfile || !memoryDb) return []
      return memoryDb.getShortTermHistory(activeProfile.daughterId, 10)
    },
    getLastMessageAt: () => {
      if (!activeProfile || !memoryDb) return null
      return memoryDb.getLastConversationTime(activeProfile.daughterId)
    },
    onTimerRequest: (req) => {
      if (!timerManager) return { ok: false, reason: 'unavailable' }
      return timerManager.handleRequest(req)
    },
    onIdleChange: () => {
      if (timerManager) timerManager.flushQueue()
    },
    onEvent: (channel, payload) => {
      if (channel === 'ai:status' && payload && payload.status) {
        if (payload.status === 'ready') {
          const mode = activeProfile ? activeProfile.inputMode || 'vad' : 'vad'
          lastAiStatusText =
            mode === 'muted' ? '已静音（右键可打字）' : mode === 'ptt' ? '按住说话 (PTT)' : '正在聆听 (VAD)'
        } else {
          lastAiStatusText = payload.message || payload.status
        }
        refreshTray()
      }
    },
    onPttAutoStop: () => {
      if (pttController && pttController.isActive()) {
        pttController.cancel('max-duration')
      }
    },
    onPttEmpty: (payload) => {
      broadcast('voice:ptt-state', { active: false, reason: (payload && payload.reason) || 'empty' })
      refreshTray()
    },
    onTurnCompleted: (turn) => {
      if (!activeProfile || !memoryDb || !currentSessionId) return
      const now = Date.now()
      memoryDb.appendConversation({
        daughterId: activeProfile.daughterId,
        sessionId: currentSessionId,
        role: 'user',
        content: turn.userText,
        source: turn.source,
        interrupted: 0,
        safetyBlocked: turn.safetyBlocked ? 1 : 0,
        createdAt: now,
      })
      memoryDb.appendConversation({
        daughterId: activeProfile.daughterId,
        sessionId: currentSessionId,
        role: 'assistant',
        content: turn.text,
        emotion: turn.emotion,
        motion: turn.motion,
        source: turn.source,
        interrupted: 0,
        safetyBlocked: turn.safetyBlocked ? 1 : 0,
        createdAt: now + 1,
      })
      broadcast('history:updated', { daughterId: activeProfile.daughterId })
    },
    onTurnInterrupted: (pending) => {
      if (!activeProfile || !memoryDb || !currentSessionId || !pending || !pending.userText) return
      memoryDb.appendConversation({
        daughterId: activeProfile.daughterId,
        sessionId: currentSessionId,
        role: 'user',
        content: pending.userText,
        source: pending.source || 'voice',
        interrupted: 1,
        safetyBlocked: 0,
        createdAt: Date.now(),
      })
      broadcast('history:updated', { daughterId: activeProfile.daughterId })
    },
  })
  aiBridge.start()
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('before-quit', (event) => {
  if (!confirmQuitIfTimersActive()) {
    event.preventDefault()
    return
  }
  powerMonitor.removeListener('resume', handleSystemPowerResume)
  screen.removeListener('display-removed', ensurePetBoundsVisible)
  screen.removeListener('display-metrics-changed', ensurePetBoundsVisible)
  globalShortcut.unregisterAll()
  if (firstGreetingTimer) {
    clearTimeout(firstGreetingTimer)
    firstGreetingTimer = null
  }
  if (timerManager) {
    timerManager.dispose()
    timerManager = null
  }
  if (pttController) {
    pttController.dispose()
    pttController = null
  }
  if (trayManager) {
    trayManager.dispose()
    trayManager = null
  }
  if (aiBridge) {
    aiBridge.dispose()
    aiBridge = null
  }
  if (memoryDb) {
    try {
      memoryDb.close()
    } catch {
      // ignore
    }
    memoryDb = null
  }
})

app.on('window-all-closed', () => {
  app.quit()
})
