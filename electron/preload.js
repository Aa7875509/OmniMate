const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

// 白名单 IPC 桥接出口（全本地语音与桌面交互能力，不暴露 Node / fs / 云端接口）
contextBridge.exposeInMainWorld('omni', {
  quitApp() {
    return ipcRenderer.invoke('app:quit')
  },
  onCornerHover(callback) {
    return subscribe('ui:corner-hover', (hovered) => callback(Boolean(hovered)))
  },

  // 本地 AI 语音与大模型底座
  getBootstrapState() {
    return ipcRenderer.invoke('app:get-bootstrap-state')
  },
  adoptDaughter(payload) {
    return ipcRenderer.invoke('daughter:adopt', payload)
  },
  updateProfile(patch) {
    return ipcRenderer.invoke('daughter:update-profile', patch)
  },
  previewVoice(payload) {
    return ipcRenderer.invoke('daughter:preview-voice', payload)
  },
  listRecentHistory(limit) {
    return ipcRenderer.invoke('history:list-recent', limit)
  },
  clearHistory() {
    return ipcRenderer.invoke('history:clear-all')
  },
  openSettings() {
    return ipcRenderer.invoke('window:open-settings')
  },
  openLlmSettings() {
    return ipcRenderer.invoke('window:open-llm-settings')
  },
  getModelVerification() {
    return ipcRenderer.invoke('models:get-verification')
  },
  selectModelDirectory() {
    return ipcRenderer.invoke('models:select-directory')
  },
  recheckModels(opts) {
    return ipcRenderer.invoke('models:recheck', { force: Boolean(opts && opts.force) })
  },
  resetModelDirectory() {
    return ipcRenderer.invoke('models:reset-directory')
  },
  getAiStatus() {
    return ipcRenderer.invoke('ai:get-status')
  },
  requestMicPermission() {
    return ipcRenderer.invoke('ai:request-mic-permission')
  },
  sendAudioChunk(uint8Array) {
    if (uint8Array instanceof Uint8Array || uint8Array instanceof ArrayBuffer) {
      ipcRenderer.send('ai:send-audio-chunk', uint8Array)
    }
  },
  sendChatText(text) {
    return ipcRenderer.invoke('ai:send-text', String(text || ''))
  },
  interruptSpeech() {
    return ipcRenderer.invoke('ai:interrupt')
  },
  notifyPlaybackFinished() {
    ipcRenderer.send('ai:playback-finished')
  },

  // 无按钮桌面窗口交互（直拖、点击穿透、显隐与右键菜单）
  setIgnoreMouseEvents(ignore) {
    ipcRenderer.send('window:set-ignore-mouse-events', Boolean(ignore))
  },
  setModalOpen(open) {
    ipcRenderer.send('window:set-modal-open', Boolean(open))
  },
  toggleWindowVisibility() {
    return ipcRenderer.invoke('window:toggle-visibility')
  },
  setVoiceMode(mode) {
    return ipcRenderer.invoke('voice:set-mode', String(mode || ''))
  },
  startPtt() {
    return ipcRenderer.invoke('voice:start-ptt')
  },
  stopPtt() {
    return ipcRenderer.invoke('voice:stop-ptt')
  },
  cancelPtt() {
    return ipcRenderer.invoke('voice:cancel-ptt')
  },
  startWindowDrag() {
    ipcRenderer.send('window:drag-start')
  },
  moveWindowDrag() {
    ipcRenderer.send('window:drag-move')
  },
  endWindowDrag() {
    ipcRenderer.send('window:drag-end')
  },
  showContextMenu(opts) {
    return ipcRenderer.invoke('window:show-context-menu', {
      muted: Boolean(opts && opts.muted),
      aiStatusText: opts && typeof opts.aiStatusText === 'string' ? opts.aiStatusText : '',
    })
  },

  // 大模型底座设置（已存的 Key 不会回传给界面）
  getLlmSettings() {
    return ipcRenderer.invoke('llm:get-settings')
  },
  saveLlmSettings(form) {
    return ipcRenderer.invoke('llm:save-settings', form)
  },
  testLlmConnection(form) {
    return ipcRenderer.invoke('llm:test', form)
  },
  clearLlmKey() {
    return ipcRenderer.invoke('llm:clear-key')
  },

  // AI 与菜单事件订阅
  onAiStatus(callback) {
    return subscribe('ai:status', callback)
  },
  onVadState(callback) {
    return subscribe('ai:vad-state', callback)
  },
  onTranscript(callback) {
    return subscribe('ai:transcript', callback)
  },
  onThinking(callback) {
    return subscribe('ai:thinking', callback)
  },
  onSpeechPlay(callback) {
    return subscribe('ai:speech-play', callback)
  },
  onSpeechStop(callback) {
    return subscribe('ai:speech-stop', callback)
  },
  onTurnDone(callback) {
    return subscribe('ai:turn-done', callback)
  },
  onAiError(callback) {
    return subscribe('ai:error', callback)
  },
  onUiAction(callback) {
    return subscribe('ui:action', callback)
  },
  onDaughterUpdated(callback) {
    return subscribe('daughter:updated', callback)
  },
  onHistoryUpdated(callback) {
    return subscribe('history:updated', callback)
  },
  onPttState(callback) {
    return subscribe('voice:ptt-state', callback)
  },
  onWindowVisibility(callback) {
    return subscribe('ui:window-visibility', callback)
  },
  onModelVerification(callback) {
    return subscribe('models:verification', callback)
  },
})
