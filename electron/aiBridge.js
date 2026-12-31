const { utilityProcess } = require('electron')
const path = require('path')
const { resolveModelPaths } = require('./modelConfig')
const {
  buildFirstMeetingGreeting,
  buildStartupGreeting,
  buildVoicePreviewGreeting,
  normalizePersona,
} = require('./persona')

const MAX_RETRIES = 3
const RETRY_DELAY_MS = 1000
const STARTUP_GREETING = buildStartupGreeting()

class AiBridge {
  /**
   * @param {object} options
   * @param {() => Electron.BrowserWindow | null} options.getWindow
   * @param {string} options.repoRoot
   * @param {string | null} [options.userDataDir]
   * @param {string | null} [options.resourcesDir]
   * @param {string | null} [options.envDir]
   * @param {boolean} [options.greetOnReady]
   * @param {{ name?: string, ownerTitle?: string }} [options.persona]
   * @param {() => Array<object>} [options.getInitialHistory]
   * @param {() => number | null} [options.getLastMessageAt]
   * @param {(req: object) => object | Promise<object>} [options.onTimerRequest]
   * @param {(busy: boolean) => void} [options.onIdleChange]
   * @param {(payload: object) => void} [options.onTurnCompleted]
   * @param {(pendingTurn: object) => void} [options.onTurnInterrupted]
   * @param {(info: object) => void} [options.onFirstReady]
   * @param {(payload: object) => void} [options.onPttAutoStop]
   * @param {(payload: object) => void} [options.onPttEmpty]
   * @param {() => Promise<object>} [options.verifyModels]
   * @param {(verification: object) => void} [options.onVerification]
   * @param {(channel: string, payload: any) => void} [options.onEvent]
   * @param {() => { provider: 'local' } | { provider: 'api', baseUrl: string, model: string, apiKey: string }} [options.getLlmConfig]
   */
  constructor(options) {
    this.getWindow = options.getWindow
    this.repoRoot = options.repoRoot
    this.userDataDir = options.userDataDir || null
    this.resourcesDir = options.resourcesDir || null
    this.envDir = options.envDir || null
    this.greetOnReady = options.greetOnReady !== false
    this.silent = Boolean(options.silent)
    this.persona = normalizePersona(options.persona)
    this.getInitialHistory = typeof options.getInitialHistory === 'function' ? options.getInitialHistory : () => []
    this.getLastMessageAt = typeof options.getLastMessageAt === 'function' ? options.getLastMessageAt : () => null
    this.onTimerRequest = typeof options.onTimerRequest === 'function' ? options.onTimerRequest : null
    this.onIdleChange = typeof options.onIdleChange === 'function' ? options.onIdleChange : null
    this.onTurnCompleted = typeof options.onTurnCompleted === 'function' ? options.onTurnCompleted : null
    this.onTurnInterrupted = typeof options.onTurnInterrupted === 'function' ? options.onTurnInterrupted : null
    this.onFirstReady = typeof options.onFirstReady === 'function' ? options.onFirstReady : null
    this.onPttAutoStop = typeof options.onPttAutoStop === 'function' ? options.onPttAutoStop : null
    this.onPttEmpty = typeof options.onPttEmpty === 'function' ? options.onPttEmpty : null
    this.verifyModels = typeof options.verifyModels === 'function' ? options.verifyModels : null
    this.onVerification = typeof options.onVerification === 'function' ? options.onVerification : null
    this.onEvent = options.onEvent || null
    this.getLlmConfig = typeof options.getLlmConfig === 'function' ? options.getLlmConfig : () => ({ provider: 'local' })

    this.worker = null
    this.status = 'booting'
    this.generation = 1
    this.startSeq = 0
    this.retryCount = 0
    this.disposed = false
    this.greeted = false
    this.firstReadyNotified = false
    this.pendingGreeting = null
    this.pendingTurn = null
    this.isSpeaking = false
    this.turnEmittedAudio = false
    this.restartTimer = null
    this.modelInfo = null
    this.lastError = null
  }

  isBusy() {
    return Boolean(this.pendingTurn || this.isSpeaking)
  }

  emitIdleIfFree() {
    if (!this.isBusy() && this.onIdleChange) {
      this.onIdleChange(false)
    }
  }

  notifyPlaybackFinished() {
    this.isSpeaking = false
    this.resetVad()
    this.emitIdleIfFree()
  }

  emitBubbleFallback({ text, emotion = 'surprised', motion = 'greet_wave' } = {}) {
    this.emit('ai:turn-done', {
      turnId: `timer-fallback-${Date.now()}`,
      generation: this.generation,
      text: String(text || ''),
      emotion,
      intensity: 0.75,
      motion,
      gaze: 'camera',
      safetyBlocked: false,
    })
  }

  emit(channel, payload) {
    const win = this.getWindow && this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
    if (this.onEvent) {
      this.onEvent(channel, payload)
    }
  }

  setStatus(status, extra = {}) {
    this.status = status
    this.emit('ai:status', {
      status,
      llmName: this.modelInfo ? this.modelInfo.llmName : null,
      tier: this.modelInfo ? this.modelInfo.tier : null,
      missing: this.modelInfo ? this.modelInfo.missing : [],
      message: extra.message || null,
      ...extra,
    })
  }

  getStatus() {
    return {
      status: this.status,
      generation: this.generation,
      llmName: this.modelInfo ? this.modelInfo.llmName : null,
      tier: this.modelInfo ? this.modelInfo.tier : null,
      missing: this.modelInfo ? this.modelInfo.missing : [],
      lastError: this.lastError,
    }
  }

  setGreetOnReady(enabled) {
    this.greetOnReady = Boolean(enabled)
  }

  setSilent(enabled) {
    this.silent = Boolean(enabled)
  }

  start() {
    if (this.disposed) return
    const seq = ++this.startSeq

    if (this.verifyModels) {
      this.setStatus('booting', { message: '正在校验本地模型完整性…' })
      Promise.resolve()
        .then(() => this.verifyModels())
        .then((verification) => {
          if (this.disposed || seq !== this.startSeq) return
          const llmConfig = this.getLlmConfig()
          const useApi = llmConfig.provider === 'api'
          const info = verification
            ? { ...verification }
            : { ok: false, missing: [], missingItems: [], corruptedItems: [] }
          if (useApi && info.ok) info.llmName = llmConfig.model
          this.modelInfo = info
          if (this.onVerification) this.onVerification(info)

          if (!info.ok) {
            const missCount = Array.isArray(info.missingItems) ? info.missingItems.length : 0
            const badCount = Array.isArray(info.corruptedItems) ? info.corruptedItems.length : 0
            const parts = []
            if (missCount > 0) parts.push(`缺少 ${missCount} 项`)
            if (badCount > 0) parts.push(`${badCount} 项校验未通过`)
            this.lastError = parts.length
              ? `本地模型${parts.join('、')}，已拒绝加载`
              : `缺少本地模型文件：${(info.missing || []).join('、')}`
            this.setStatus('missing-models', { message: this.lastError, verification: info })
            return
          }

          this.spawnWorker()
        })
        .catch((err) => {
          if (this.disposed || seq !== this.startSeq) return
          console.error('[AI Bridge verifyModels error]', err && err.message ? err.message : err)
          this.lastError = '本地模型校验失败，请重新选择模型目录'
          this.setStatus('missing-models', { message: this.lastError })
        })
      return
    }

    const llmConfig = this.getLlmConfig()
    const useApi = llmConfig.provider === 'api'
    const modelInfo = resolveModelPaths({
      requireLocalLlm: !useApi,
      envDir: this.envDir,
      repoRoot: this.repoRoot,
      userDataDir: this.userDataDir,
      resourcesDir: this.resourcesDir,
    })
    if (useApi) modelInfo.llmName = llmConfig.model
    this.modelInfo = modelInfo

    if (!modelInfo.ok) {
      this.lastError = `缺少本地模型文件：${modelInfo.missing.join('、')}`
      this.setStatus('missing-models', { message: this.lastError })
      return
    }

    this.spawnWorker()
  }

  /** 大模型设置变更后重启子进程，使新配置生效。 */
  reload() {
    if (this.disposed) return
    this.startSeq += 1
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    this.flushPendingInterruptedTurn()
    const old = this.worker
    this.worker = null
    if (old) old.kill()
    this.retryCount = 0
    this.generation += 1
    this.emit('ai:speech-stop', { reason: 'llm-changed', generation: this.generation })
    this.start()
  }

  spawnWorker() {
    if (this.disposed || !this.modelInfo || !this.modelInfo.ok) return
    if (this.worker) {
      try {
        this.worker.kill()
      } catch {
        // ignore
      }
      this.worker = null
    }

    const workerPath = path.join(__dirname, 'aiWorker.mjs')
    const w = utilityProcess.fork(workerPath, [], {
      serviceName: 'OmniMateAI',
      stdio: 'pipe',
    })
    this.worker = w

    if (w.stderr) {
      w.stderr.on('data', (chunk) => {
        const s = chunk.toString().trim()
        if (s && !s.includes('Duplicated word')) {
          console.error('[AI Worker stderr]', s.slice(0, 300))
        }
      })
    }

    w.on('message', (msg) => {
      if (this.worker !== w || !msg || typeof msg !== 'object') return
      this.handleWorkerMessage(msg)
    })

    w.on('exit', (code) => {
      if (this.worker !== w) return
      this.worker = null
      this.pendingTurn = null
      this.isSpeaking = false
      this.turnEmittedAudio = false
      if (this.disposed) return

      this.retryCount += 1
      this.generation += 1
      this.emit('ai:speech-stop', { reason: 'worker-exit', generation: this.generation })
      this.emitIdleIfFree()

      if (this.retryCount <= MAX_RETRIES) {
        this.setStatus('restarting', {
          message: '我走神了一下，正在缓过来～',
          retryCount: this.retryCount,
          exitCode: code,
        })
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null
          this.spawnWorker()
        }, RETRY_DELAY_MS)
      } else {
        this.lastError = `语音子进程异常退出（code=${code}），已停止自动重启`
        this.setStatus('error', { message: this.lastError })
      }
    })

    this.setStatus(this.retryCount > 0 ? 'restarting' : 'booting', {
      message: this.retryCount > 0 ? '我走神了一下，正在缓过来～' : `正在唤醒${this.persona.name}本地语音大脑…`,
    })

    let initialHistory = []
    let lastMessageAt = null
    try {
      const loaded = this.getInitialHistory()
      if (Array.isArray(loaded)) initialHistory = loaded
    } catch {
      initialHistory = []
    }
    try {
      const ts = this.getLastMessageAt()
      if (typeof ts === 'number' && Number.isFinite(ts)) lastMessageAt = ts
    } catch {
      lastMessageAt = null
    }

    w.postMessage({
      type: 'init',
      paths: this.modelInfo.paths,
      llmName: this.modelInfo.llmName,
      persona: this.persona,
      initialHistory,
      lastMessageAt,
      llm: this.getLlmConfig(),
      generation: this.generation,
    })
  }

  handleWorkerMessage(msg) {
    if (typeof msg.generation === 'number' && msg.generation < this.generation) {
      return
    }

    switch (msg.type) {
      case 'ready':
        this.retryCount = 0
        this.lastError = null
        this.setStatus('ready', {
          loadMs: msg.loadMs,
          rssMB: msg.rssMB,
          llmName: msg.llmName,
          pid: msg.pid,
          message: `${this.persona.name}已就绪`,
        })
        if (!this.firstReadyNotified) {
          this.firstReadyNotified = true
          if (this.onFirstReady) this.onFirstReady(msg)
        }
        if (this.pendingGreeting) {
          const kind = this.pendingGreeting
          this.pendingGreeting = null
          this.greeted = true
          const text =
            kind === 'first-meeting'
              ? buildFirstMeetingGreeting(this.persona)
              : buildStartupGreeting(this.persona)
          this.speakDirect(text, 'happy')
        } else if (this.greetOnReady && !this.greeted) {
          this.greeted = true
          this.speakDirect(buildStartupGreeting(this.persona), 'happy')
        }
        break
      case 'vad-state':
        this.emit('ai:vad-state', { active: Boolean(msg.active), generation: msg.generation })
        break
      case 'ptt-auto-stop':
        if (this.onPttAutoStop) {
          this.onPttAutoStop({ reason: msg.reason || 'max-duration', generation: msg.generation })
        }
        break
      case 'ptt-empty':
        if (this.onPttEmpty) {
          this.onPttEmpty({ reason: msg.reason || 'empty', generation: msg.generation })
        } else {
          this.emit('voice:ptt-state', { active: false, reason: msg.reason || 'empty', generation: msg.generation })
        }
        break
      case 'asr-result':
        this.emit('ai:transcript', { text: String(msg.text || ''), generation: msg.generation })
        break
      case 'timer-request': {
        const replyBase = { type: 'timer-reply', requestId: msg.requestId || '' }
        if (!this.onTimerRequest) {
          if (this.worker) this.worker.postMessage({ ...replyBase, ok: false, reason: 'unavailable' })
          break
        }
        Promise.resolve()
          .then(() => this.onTimerRequest(msg))
          .then((res) => {
            if (this.worker) {
              this.worker.postMessage({ ...replyBase, ...(res || { ok: false }) })
            }
          })
          .catch(() => {
            if (this.worker) {
              this.worker.postMessage({ ...replyBase, ok: false, reason: 'error' })
            }
          })
        break
      }
      case 'thinking':
        this.turnEmittedAudio = false
        this.pendingTurn = {
          turnId: msg.turnId,
          generation: msg.generation,
          userText: String(msg.userText || ''),
          source: msg.source === 'text' ? 'text' : 'voice',
        }
        this.emit('ai:thinking', {
          turnId: msg.turnId,
          generation: msg.generation,
          userText: msg.userText,
          source: msg.source,
        })
        break
      case 'speech-chunk':
        this.isSpeaking = true
        this.turnEmittedAudio = true
        this.emit('ai:speech-play', {
          turnId: msg.turnId,
          generation: msg.generation,
          idx: msg.idx,
          text: msg.text,
          emotion: msg.emotion,
          motion: msg.motion,
          sampleRate: msg.sampleRate,
          pcm16Bytes: msg.pcm16Bytes,
          durationMs: msg.durationMs,
        })
        break
      case 'turn-done': {
        const isGreet = String(msg.turnId || '').startsWith('greet-')
        const completedTurn = {
          turnId: msg.turnId,
          generation: msg.generation,
          userText: typeof msg.userText === 'string' ? msg.userText : '',
          source: msg.source === 'text' ? 'text' : 'voice',
          text: String(msg.text || ''),
          emotion: msg.emotion || 'neutral',
          intensity: msg.intensity,
          motion: msg.motion || 'none',
          gaze: msg.gaze || 'camera',
          safetyBlocked: Boolean(msg.safetyBlocked),
        }
        if (this.pendingTurn && this.pendingTurn.turnId === msg.turnId) {
          this.pendingTurn = null
        }
        if (!this.turnEmittedAudio) {
          this.isSpeaking = false
          this.emitIdleIfFree()
        }
        this.turnEmittedAudio = false
        if (!isGreet && completedTurn.userText && this.onTurnCompleted) {
          this.onTurnCompleted(completedTurn)
        }
        this.emit('ai:turn-done', {
          turnId: completedTurn.turnId,
          generation: completedTurn.generation,
          text: completedTurn.text,
          emotion: completedTurn.emotion,
          intensity: completedTurn.intensity,
          motion: completedTurn.motion,
          gaze: completedTurn.gaze,
          safetyBlocked: completedTurn.safetyBlocked,
        })
        break
      }
      case 'turn-error':
        if (this.pendingTurn && this.pendingTurn.turnId === msg.turnId) {
          this.pendingTurn = null
        }
        this.isSpeaking = false
        this.turnEmittedAudio = false
        this.lastError = msg.error
        this.emit('ai:error', { code: 'turn-error', message: msg.userMessage || '刚才没想好，再跟我说一次好不好？', detail: msg.error })
        this.emitIdleIfFree()
        break
      case 'fatal':
        console.error('[AI Bridge fatal]', msg.error)
        this.lastError = msg.error
        this.setStatus('error', { message: '本地语音大脑启动失败，请检查模型文件' })
        break
      default:
        break
    }
  }

  configureSession({ persona, initialHistory = [], resetHistory = false, lastMessageAt = null } = {}) {
    if (persona) {
      this.persona = normalizePersona(persona)
    }
    if (this.worker) {
      this.worker.postMessage({
        type: 'configure-session',
        persona: this.persona,
        initialHistory: Array.isArray(initialHistory) ? initialHistory : [],
        resetHistory: Boolean(resetHistory),
        lastMessageAt: typeof lastMessageAt === 'number' && Number.isFinite(lastMessageAt) ? lastMessageAt : null,
      })
    }
  }

  clearHistory() {
    this.pendingTurn = null
    if (this.worker) {
      this.worker.postMessage({ type: 'clear-history' })
    }
  }

  speakGreeting(kind = 'startup', emotion = 'happy') {
    if (this.worker && this.status === 'ready') {
      this.greeted = true
      const text =
        kind === 'first-meeting'
          ? buildFirstMeetingGreeting(this.persona)
          : buildStartupGreeting(this.persona)
      return this.speakDirect(text, emotion)
    }
    this.pendingGreeting = kind
    return { ok: true, queued: true }
  }

  previewVoice(personaOverride) {
    if (!this.worker || this.status !== 'ready') {
      return { ok: false, message: '语音引擎还在准备中，稍后再试听哦' }
    }
    const targetPersona = normalizePersona(personaOverride || this.persona)
    return this.speakDirect(buildVoicePreviewGreeting(targetPersona), 'happy')
  }

  sendAudioChunk(pcm16Bytes) {
    if (!this.worker || this.status !== 'ready') return
    if (!pcm16Bytes || pcm16Bytes.byteLength === 0 || pcm16Bytes.byteLength > 65536) return
    const copy = new Uint8Array(pcm16Bytes.byteLength)
    copy.set(pcm16Bytes instanceof Uint8Array ? pcm16Bytes : new Uint8Array(pcm16Bytes))
    this.worker.postMessage({
      type: 'audio-chunk',
      pcm16Bytes: copy,
      generation: this.generation,
    })
  }

  flushPendingInterruptedTurn() {
    if (!this.pendingTurn) return
    const interruptedTurn = this.pendingTurn
    this.pendingTurn = null
    if (this.onTurnInterrupted) {
      this.onTurnInterrupted(interruptedTurn)
    }
  }

  sendText(text) {
    const clean = String(text || '').trim().slice(0, 500)
    if (!clean) return { ok: false, message: '内容不能为空' }
    if (!this.worker || this.status !== 'ready') {
      return { ok: false, message: `${this.persona.name}还在唤醒中，稍等一下呀` }
    }
    this.flushPendingInterruptedTurn()
    this.generation += 1
    this.emit('ai:speech-stop', { reason: 'new-turn', generation: this.generation })
    this.worker.postMessage({
      type: 'chat-text',
      text: clean,
      silent: this.silent,
      generation: this.generation,
    })
    return { ok: true, generation: this.generation }
  }

  speakDirect(text, emotion = 'happy', opts = {}) {
    if (!this.worker || this.status !== 'ready') return { ok: false }
    const silent = typeof opts.silent === 'boolean' ? opts.silent : this.silent
    const recordHistory = opts.recordHistory !== false
    if (!silent) {
      this.isSpeaking = true
      this.turnEmittedAudio = true
    } else {
      this.turnEmittedAudio = false
    }
    this.worker.postMessage({
      type: 'speak-direct',
      text,
      emotion,
      silent,
      recordHistory,
      generation: this.generation,
    })
    return { ok: true, generation: this.generation }
  }

  interrupt() {
    this.flushPendingInterruptedTurn()
    this.isSpeaking = false
    this.turnEmittedAudio = false
    this.generation += 1
    this.emit('ai:speech-stop', { reason: 'interrupt', generation: this.generation })
    if (this.worker) {
      this.worker.postMessage({
        type: 'cancel',
        generation: this.generation,
      })
    }
    this.emitIdleIfFree()
    return { ok: true, generation: this.generation }
  }

  startPtt() {
    if (!this.worker || this.status !== 'ready') {
      return { ok: false, message: `${this.persona.name}还在唤醒中，稍等一下呀` }
    }
    this.flushPendingInterruptedTurn()
    this.generation += 1
    this.emit('ai:speech-stop', { reason: 'ptt-start', generation: this.generation })
    this.worker.postMessage({
      type: 'ptt-start',
      generation: this.generation,
    })
    return { ok: true, generation: this.generation }
  }

  stopPtt({ discardTooShort = false, reason = 'released' } = {}) {
    if (this.worker) {
      this.worker.postMessage({
        type: 'ptt-stop',
        discardTooShort: Boolean(discardTooShort),
        reason,
        generation: this.generation,
      })
    }
    return { ok: true, generation: this.generation }
  }

  cancelPtt() {
    if (this.worker) {
      this.worker.postMessage({
        type: 'ptt-cancel',
        generation: this.generation,
      })
    }
    return { ok: true, generation: this.generation }
  }

  resetVad() {
    if (this.worker) {
      this.worker.postMessage({ type: 'vad-reset' })
    }
  }

  dispose() {
    this.disposed = true
    this.startSeq += 1
    this.pendingTurn = null
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    if (this.worker) {
      try {
        this.worker.kill()
      } catch {
        // ignore
      }
      this.worker = null
    }
  }
}

module.exports = { AiBridge, STARTUP_GREETING }
