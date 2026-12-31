<script setup>
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
import rig from '../assets/mochi2dRig.json'
import { createAudioPlayback } from '../utils/audioPlayback.mjs'
import { createMicCapture } from '../utils/micCapture.mjs'
import {
  EXPRESSION_PROFILES,
  beginTransition,
  createTransitionState,
  stepTransition,
} from '../utils/expressionTransition.mjs'
import { computeTargetFrameIntervalMs, sampleAlphaMask } from '../utils/stagePerf.mjs'

const EXPRESSIONS = [
  { id: 'neutral', label: '默认' },
  { id: 'happy', label: '开心' },
  { id: 'shy', label: '害羞' },
  { id: 'curious', label: '好奇' },
  { id: 'pout', label: '嘟嘴' },
  { id: 'sad', label: '委屈' },
  { id: 'surprised', label: '惊讶' },
  { id: 'sleepy', label: '困倦' },
  { id: 'relaxed', label: '闭眼笑' },
]

const STATUS_LABELS = {
  booting: '唤醒中…',
  ready: '正在聆听',
  'missing-models': '缺少本地模型',
  restarting: '恢复中…',
  error: '语音不可用',
}

const canvasRef = ref(null)
const textInputRef = ref(null)
const activeExpression = ref('neutral')
const statusTip = ref('')
const toastVisible = ref(false)
const ready = ref(false)
const micMuted = ref(false)
const micActive = ref(false)
const aiStatus = ref('booting')
const aiStatusText = ref(STATUS_LABELS.booting)
const textInputOpen = ref(false)
const draftText = ref('')
const daughterName = ref('小糯米')
const voiceMode = ref('vad')
const pttHotkey = ref('Option+Space')
const pttActive = ref(false)
const petHovered = ref(false)
const windowVisible = ref(true)

let rafId = 0
let frameTimer = 0
let lastTime = 0
let lastFrameRenderAt = 0
let canvasCtx = null
let hitMask = null
let toastTimer = 0
let echoResumeTimer = 0
let disposed = false
let unsubscribers = []
let audioPlayback = null
let micCapture = null
let lastIgnoreSent = null
let lastHitTestAt = 0
let spacePttHeld = false
let isThinking = false
let spokeInCurrentTurn = false
let latestGeneration = 0

// Pointer drag state (button-free direct window dragging)
let pointerDown = false
let isDraggingWin = false
let downX = 0
let downY = 0

const sprites = {
  body: null,
  ahoge: null,
  blink: null,
  heads: {},
  mouths: {},
}

// Live2D-style physics & procedural motion state
const state = {
  pointerX: 0,
  pointerY: 0,
  headAngle: 0,
  headVel: 0,
  headOffsetX: 0,
  headOffsetY: 0,
  ahogeAngle: 0,
  ahogeVel: 0,
  hopPhase: 0,
  hopAmp: 0,
  wobbleAmp: 0,
  wobblePhase: 0,
  blinkTimer: 2.2,
  blinkProgress: 0,
  blinkState: 'idle',
  doubleBlinkQueued: false,
  // Real WebAudio lip-sync state driven by AnalyserNode
  isSpeaking: false,
  activeViseme: 'closed',
  speakBlend: 0,
  // Expression transition & choreographed posture state
  exprTrans: createTransitionState('neutral'),
  exprFaceAlpha: 1,
  exprBlinkOverlay: 0,
  exprTilt: 0,
  exprDipY: 0,
  breathRate: 1.0,
  breathPhase: 0,
  reactionTimer: 0,
  baseExpression: 'neutral',
  idleActionTimer: 7.0 + Math.random() * 6.0,
  idleTiltTarget: 0,
  idleTiltTimer: 0,
  particles: [],
  drawRect: { x: 0, y: 0, w: 1, h: 1 },
  lastBodySwayX: 0,
  lastHopY: 0,
}

function showToast(text, durationMs = 3000) {
  statusTip.value = text
  toastVisible.value = Boolean(text)
  if (toastTimer) clearTimeout(toastTimer)
  if (durationMs > 0) {
    toastTimer = window.setTimeout(() => {
      toastVisible.value = false
    }, durationMs)
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`))
    img.src = src
  })
}

function buildHitMask() {
  if (!sprites.body || !sprites.heads.neutral) {
    hitMask = null
    return
  }
  const w = Math.max(1, Math.round(rig.width / 4))
  const h = Math.max(1, Math.round(rig.height / 4))
  const offscreen = document.createElement('canvas')
  offscreen.width = w
  offscreen.height = h
  const octx = offscreen.getContext('2d', { willReadFrequently: true })
  if (!octx) {
    hitMask = null
    return
  }
  octx.clearRect(0, 0, w, h)
  octx.drawImage(sprites.body, 0, 0, w, h)
  octx.drawImage(sprites.heads.neutral, 0, 0, w, h)
  if (sprites.ahoge) {
    octx.drawImage(sprites.ahoge, 0, 0, w, h)
  }
  const data = octx.getImageData(0, 0, w, h).data
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    alpha[i] = data[i * 4 + 3]
  }
  hitMask = { width: w, height: h, alpha }
}

async function loadAssets() {
  const [body, ahoge, blink, mouthClosed, mouthAa, mouthOu, mouthOh, ...headImgs] = await Promise.all([
    loadImage('./mochi-2d/layers/body.png'),
    loadImage('./mochi-2d/layers/ahoge.png'),
    loadImage('./mochi-2d/layers/blink.png'),
    loadImage('./mochi-2d/layers/mouth_closed.png'),
    loadImage('./mochi-2d/layers/mouth_aa.png'),
    loadImage('./mochi-2d/layers/mouth_ou.png'),
    loadImage('./mochi-2d/layers/mouth_oh.png'),
    ...EXPRESSIONS.map((e) => loadImage(`./mochi-2d/layers/head_${e.id}.png`)),
  ])
  if (disposed) return
  sprites.body = body
  sprites.ahoge = ahoge
  sprites.blink = blink
  sprites.mouths = { closed: mouthClosed, aa: mouthAa, ou: mouthOu, oh: mouthOh }
  EXPRESSIONS.forEach((e, idx) => {
    sprites.heads[e.id] = headImgs[idx]
  })
  buildHitMask()
  ready.value = true
}

function setExpression(id, temporarySeconds = 0, { withMotion = true, emitSparkle = false } = {}) {
  const profile = EXPRESSION_PROFILES[id]
  if (!sprites.heads[id] || !profile) return
  if (id !== activeExpression.value) {
    beginTransition(state.exprTrans, id)
  }
  activeExpression.value = id
  if (temporarySeconds > 0) {
    state.reactionTimer = temporarySeconds
  } else {
    state.baseExpression = id
    state.reactionTimer = 0
  }
  if (withMotion) {
    if (profile.hopAmp > 0) {
      state.hopAmp = Math.max(state.hopAmp, profile.hopAmp)
      if (state.hopAmp === profile.hopAmp) state.hopPhase = 0
    }
    if (profile.wobbleAmp > 0) {
      state.wobbleAmp = Math.max(state.wobbleAmp, profile.wobbleAmp)
      if (state.wobbleAmp === profile.wobbleAmp) state.wobblePhase = 0
    }
    state.ahogeVel += profile.ahogeImpulse
  }
  if (emitSparkle && (id === 'happy' || id === 'relaxed')) {
    spawnParticles(
      state.drawRect.x + state.drawRect.w * 0.5,
      state.drawRect.y + state.drawRect.h * 0.22,
      3,
      id === 'happy' ? 'star' : 'heart'
    )
  }
}

function applyMotionHint(motion) {
  if (!motion || motion === 'none') return
  if (motion === 'greet_wave' || motion === 'happy_hop') {
    state.hopAmp = Math.max(state.hopAmp, 12)
    state.hopPhase = 0
    state.ahogeVel += 9.5
  } else if (motion === 'think_tilt' || motion === 'idle_look_curious') {
    state.idleTiltTarget = -0.075
    state.idleTiltTimer = 1.8
    state.ahogeVel -= 5.0
  } else if (motion === 'shy_fidget' || motion === 'pout_down') {
    state.wobbleAmp = Math.max(state.wobbleAmp, 0.06)
    state.wobblePhase = 0
  } else if (motion === 'sleepy_yawn') {
    state.idleTiltTarget = 0.055
    state.idleTiltTimer = 2.0
  }
}

function spawnParticles(cx, cy, count = 6, kind = 'heart') {
  const palette = ['#ff8fb1', '#ffb7c5', '#ffd86b', '#9ad7f5']
  for (let i = 0; i < count; i++) {
    state.particles.push({
      x: cx + (Math.random() - 0.5) * 64,
      y: cy + (Math.random() - 0.5) * 28,
      vx: (Math.random() - 0.5) * 36,
      vy: -40 - Math.random() * 44,
      size: 10 + Math.random() * 8,
      alpha: 1,
      life: 0,
      maxLife: 0.95 + Math.random() * 0.5,
      rot: (Math.random() - 0.5) * 0.5,
      color: palette[i % palette.length],
      kind: i % 2 === 0 ? kind : 'star',
    })
  }
}

function triggerReaction(zone, clientX, clientY) {
  const canvas = canvasRef.value
  const rect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: 260, height: 380 }
  const px = clientX !== undefined ? clientX - rect.left : state.drawRect.x + state.drawRect.w * 0.5
  const py = clientY !== undefined ? clientY - rect.top : state.drawRect.y + state.drawRect.h * 0.25

  state.idleTiltTarget = 0
  state.idleTiltTimer = 0

  if (zone === 'head') {
    setExpression(Math.random() > 0.45 ? 'relaxed' : 'happy', 2.4, { withMotion: true, emitSparkle: false })
    state.hopAmp = 14
    state.hopPhase = 0
    state.ahogeVel += 12.0
    spawnParticles(px, py, 6, 'heart')
    if (!state.isSpeaking) showToast('嘿嘿～最喜欢被摸头啦 ♥')
  } else if (zone === 'cheek') {
    setExpression(Math.random() > 0.5 ? 'shy' : 'pout', 2.2, { withMotion: true, emitSparkle: false })
    state.wobbleAmp = 0.085
    state.wobblePhase = 0
    state.ahogeVel -= 9.5
    spawnParticles(px, py, 5, 'heart')
    if (!state.isSpeaking) showToast('唔…别戳人家脸颊嘛 >_<')
  } else {
    setExpression(Math.random() > 0.5 ? 'happy' : 'surprised', 2.0, { withMotion: true, emitSparkle: false })
    state.hopAmp = 11
    state.hopPhase = 0
    state.ahogeVel += 8.5
    spawnParticles(px, py, 5, 'star')
    if (!state.isSpeaking) showToast(`${daughterName.value}在陪着你哦 ✦`)
  }
}

function syncClickThrough(ignore) {
  const next = Boolean(ignore)
  if (lastIgnoreSent === next) return
  lastIgnoreSent = next
  if (window.omni && typeof window.omni.setIgnoreMouseEvents === 'function') {
    window.omni.setIgnoreMouseEvents(next)
  }
}

function isOverInteractiveControl(target) {
  return Boolean(
    target && typeof target.closest === 'function' && target.closest('.mochi2d-ptt-btn, .mochi2d-input-bar')
  )
}

function hitTestCanvas(clientX, clientY) {
  const canvas = canvasRef.value
  if (!canvas || !ready.value || !hitMask) return false
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  const dr = state.drawRect
  if (!dr || dr.w <= 0 || dr.h <= 0) return false
  const x = clientX - rect.left - state.lastBodySwayX
  const y = clientY - rect.top - state.lastHopY
  const u = (x - dr.x) / dr.w
  const v = (y - dr.y) / dr.h
  return sampleAlphaMask(hitMask, u, v, 2, 16)
}

function handlePointerMove(e) {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1
  const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1
  state.pointerX = Math.max(-1, Math.min(1, nx))
  state.pointerY = Math.max(-1, Math.min(1, ny))

  const overControl = isOverInteractiveControl(e.target)
  if (pointerDown || isDraggingWin || textInputOpen.value || pttActive.value || overControl) {
    if (overControl || isDraggingWin || pttActive.value) petHovered.value = true
    syncClickThrough(false)
  } else {
    const now = performance.now()
    if (now - lastHitTestAt >= 33) {
      lastHitTestAt = now
      const hit = hitTestCanvas(e.clientX, e.clientY)
      petHovered.value = hit
      syncClickThrough(!hit)
    }
  }

  if (pointerDown && window.omni) {
    const dist = Math.hypot(e.screenX - downX, e.screenY - downY)
    if (!isDraggingWin && dist > 5) {
      isDraggingWin = true
      if (typeof window.omni.startWindowDrag === 'function') {
        window.omni.startWindowDrag()
      }
    }
    if (isDraggingWin && typeof window.omni.moveWindowDrag === 'function') {
      window.omni.moveWindowDrag()
    }
  }
}

function handlePointerDown(e) {
  if (e.button !== 0 || textInputOpen.value || !hitTestCanvas(e.clientX, e.clientY)) return
  syncClickThrough(false)
  pointerDown = true
  isDraggingWin = false
  downX = e.screenX
  downY = e.screenY
}

function handlePointerUp(e) {
  if (!pointerDown) return
  pointerDown = false
  if (isDraggingWin) {
    isDraggingWin = false
    if (window.omni && typeof window.omni.endWindowDrag === 'function') {
      window.omni.endWindowDrag()
    }
    return
  }
  if (!ready.value || !canvasRef.value) return
  const rect = canvasRef.value.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const dr = state.drawRect
  const u = (x - dr.x) / Math.max(dr.w, 1)
  const v = (y - dr.y) / Math.max(dr.h, 1)
  if (u < 0.05 || u > 0.95 || v < 0.0 || v > 1.0) return

  const hb = rig.hitboxes
  const inBox = (b) => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h
  if (inBox(hb.head)) {
    triggerReaction('head', e.clientX, e.clientY)
  } else if (inBox(hb.cheek)) {
    triggerReaction('cheek', e.clientX, e.clientY)
  } else {
    triggerReaction('body', e.clientX, e.clientY)
  }
}

function handlePointerLeave() {
  state.pointerX = 0
  state.pointerY = 0
  petHovered.value = false
  if (!pointerDown && !isDraggingWin && !textInputOpen.value && !pttActive.value) {
    syncClickThrough(true)
  }
}

function handleContextMenu(e) {
  if (e && !hitTestCanvas(e.clientX, e.clientY)) return
  if (window.omni && typeof window.omni.showContextMenu === 'function') {
    window.omni.showContextMenu({
      muted: micMuted.value,
      aiStatusText: aiStatusText.value,
    })
  }
}

async function openTextInput() {
  textInputOpen.value = true
  draftText.value = ''
  if (window.omni && typeof window.omni.setModalOpen === 'function') {
    window.omni.setModalOpen(true)
  }
  syncClickThrough(false)
  await nextTick()
  if (textInputRef.value) textInputRef.value.focus()
}

function closeTextInput() {
  textInputOpen.value = false
  draftText.value = ''
  if (window.omni && typeof window.omni.setModalOpen === 'function') {
    window.omni.setModalOpen(false)
  }
  syncClickThrough(!petHovered.value && !pttActive.value)
}

async function submitChatText() {
  const text = draftText.value.trim()
  if (!text) {
    closeTextInput()
    return
  }
  closeTextInput()
  if (window.omni && typeof window.omni.sendChatText === 'function') {
    const res = await window.omni.sendChatText(text)
    if (res && !res.ok && res.message) {
      showToast(res.message, 2600)
    }
  }
}

async function beginHoldPtt() {
  if (voiceMode.value !== 'ptt') return
  if (window.omni && typeof window.omni.startPtt === 'function') {
    const res = await window.omni.startPtt()
    if (res && !res.ok && res.message) {
      showToast(res.message, 2200)
    }
  }
}

async function endHoldPtt() {
  if (window.omni && typeof window.omni.stopPtt === 'function') {
    await window.omni.stopPtt()
  }
}

function handleKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (textInputOpen.value) closeTextInput()
    else void openTextInput()
    return
  }
  if (e.code === 'Space' && voiceMode.value === 'ptt' && !textInputOpen.value && !e.repeat) {
    e.preventDefault()
    spacePttHeld = true
    void beginHoldPtt()
    return
  }
  if (e.key === 'Escape') {
    if (textInputOpen.value) {
      closeTextInput()
      return
    }
    if (pttActive.value) {
      spacePttHeld = false
      if (window.omni && typeof window.omni.cancelPtt === 'function') {
        void window.omni.cancelPtt()
      }
      return
    }
    if (isThinking || state.isSpeaking || (audioPlayback && audioPlayback.isPlaying())) {
      isThinking = false
      spokeInCurrentTurn = false
      if (audioPlayback) audioPlayback.stop()
      state.isSpeaking = false
      state.activeViseme = 'closed'
      setExpression('neutral', 0, { withMotion: false })
      toastVisible.value = false
      if (window.omni && typeof window.omni.interruptSpeech === 'function') {
        void window.omni.interruptSpeech()
      }
    }
  }
}

function handleKeyup(e) {
  if (e.code === 'Space' && spacePttHeld) {
    e.preventDefault()
    spacePttHeld = false
    void endHoldPtt()
  }
}

function shouldCaptureMic() {
  if (disposed || !windowVisible.value || aiStatus.value !== 'ready') return false
  if (voiceMode.value === 'ptt') return pttActive.value
  if (voiceMode.value === 'muted') return false
  return !micMuted.value && !state.isSpeaking
}

function updateAiStatusLabel(status, extraMsg) {
  aiStatus.value = status
  if (status === 'ready') {
    if (voiceMode.value === 'muted' || micMuted.value) {
      aiStatusText.value = '已静音（右键可打字）'
    } else if (voiceMode.value === 'ptt') {
      aiStatusText.value = pttActive.value ? '正在录音 (PTT)' : '按住说话 (PTT)'
    } else {
      aiStatusText.value = micActive.value ? '正在聆听 (VAD)' : '已就绪'
    }
  } else {
    aiStatusText.value = extraMsg || STATUS_LABELS[status] || status
  }
}

let micStarting = false
async function syncMicCaptureState() {
  const wantCapture = shouldCaptureMic()
  if (!wantCapture) {
    if (micCapture && micCapture.isRunning()) {
      micCapture.setPaused(true)
    }
    return
  }

  if (!micCapture) {
    micCapture = createMicCapture({
      onChunk: (chunk) => {
        if (window.omni && typeof window.omni.sendAudioChunk === 'function') {
          window.omni.sendAudioChunk(chunk)
        }
      },
    })
  }
  if (micCapture.isRunning()) {
    micCapture.setPaused(false)
    return
  }
  if (micStarting) return
  micStarting = true
  try {
    if (window.omni && typeof window.omni.requestMicPermission === 'function') {
      const perm = await window.omni.requestMicPermission().catch(() => ({ granted: false }))
      if (!perm || !perm.granted) {
        micActive.value = false
        updateAiStatusLabel(aiStatus.value)
        showToast('未获麦克风权限，右键可打字聊天', 3200)
        return
      }
    }
    const res = await micCapture.start()
    if (disposed) {
      micCapture.stop()
      return
    }
    micActive.value = Boolean(res && res.ok)
    updateAiStatusLabel(aiStatus.value)
    if (!res || !res.ok) {
      showToast('未检测到麦克风，右键可打字聊天', 3200)
      return
    }
    micCapture.setPaused(!shouldCaptureMic())
  } finally {
    micStarting = false
  }
}

function setMuted(nextMuted) {
  micMuted.value = Boolean(nextMuted)
  void syncMicCaptureState()
  updateAiStatusLabel(aiStatus.value)
  showToast(micMuted.value ? '已静音麦克风' : '已恢复麦克风监听', 1800)
}

function applyProfileSettings(profile, { announce = false } = {}) {
  if (!profile) return
  if (typeof profile.name === 'string' && profile.name.trim()) {
    daughterName.value = profile.name.trim()
  }
  if (typeof profile.hotkey === 'string' && profile.hotkey.trim()) {
    pttHotkey.value = profile.hotkey.trim()
  }
  if (profile.inputMode && profile.inputMode !== voiceMode.value) {
    voiceMode.value = profile.inputMode
    micMuted.value = profile.inputMode === 'muted'
    if (profile.inputMode === 'muted') {
      if (audioPlayback) audioPlayback.stop()
      state.isSpeaking = false
      state.activeViseme = 'closed'
    }
    void syncMicCaptureState()
    updateAiStatusLabel(aiStatus.value)
    if (announce) {
      const modeTip =
        profile.inputMode === 'ptt'
          ? `已切到按住说话（${pttHotkey.value}）`
          : profile.inputMode === 'muted'
            ? '已切到仅文字 / 静音模式'
            : '已切到持续监听（VAD）'
      showToast(modeTip, 2200)
    }
  }
}

function setupAiBridge() {
  audioPlayback = createAudioPlayback({
    onSentenceStart: ({ text, emotion, motion }) => {
      if (echoResumeTimer) {
        clearTimeout(echoResumeTimer)
        echoResumeTimer = 0
      }
      isThinking = false
      spokeInCurrentTurn = true
      state.isSpeaking = true
      if (micCapture) micCapture.setPaused(true)
      if (emotion) setExpression(emotion, 0, { withMotion: true, emitSparkle: emotion === 'happy' })
      if (motion) applyMotionHint(motion)
      if (text) showToast(text, 0)
    },
    onIdle: () => {
      state.isSpeaking = false
      state.activeViseme = 'closed'
      if (window.omni && typeof window.omni.notifyPlaybackFinished === 'function') {
        window.omni.notifyPlaybackFinished()
      }
      // Keep top bubble visible for 3.2s after speech completes
      if (toastVisible.value && statusTip.value) {
        if (toastTimer) clearTimeout(toastTimer)
        toastTimer = window.setTimeout(() => {
          toastVisible.value = false
        }, 3200)
      }
      // Strict half-duplex echo tail before resuming mic listening
      if (echoResumeTimer) clearTimeout(echoResumeTimer)
      echoResumeTimer = window.setTimeout(() => {
        echoResumeTimer = 0
        void syncMicCaptureState()
      }, 400)
    },
  })

  if (!window.omni) return

  if (typeof window.omni.onAiStatus === 'function') {
    unsubscribers.push(
      window.omni.onAiStatus((payload) => {
        if (!payload || !payload.status) return
        updateAiStatusLabel(payload.status, payload.message)
        if (payload.status === 'ready') {
          void syncMicCaptureState()
        } else if (payload.message) {
          showToast(payload.message, payload.status === 'error' || payload.status === 'missing-models' ? 5000 : 2400)
        }
      })
    )
  }

  if (typeof window.omni.onVadState === 'function') {
    unsubscribers.push(
      window.omni.onVadState((payload) => {
        if (!payload || state.isSpeaking || voiceMode.value !== 'vad') return
        if (payload.active) {
          state.idleTiltTarget = -0.06
          state.idleTiltTimer = 1.6
          showToast('在听啦…', 1500)
        }
      })
    )
  }

  if (typeof window.omni.onPttState === 'function') {
    unsubscribers.push(
      window.omni.onPttState((payload) => {
        if (!payload) return
        if (payload.active) {
          if (echoResumeTimer) {
            clearTimeout(echoResumeTimer)
            echoResumeTimer = 0
          }
          if (audioPlayback) audioPlayback.stop()
          state.isSpeaking = false
          pttActive.value = true
          syncClickThrough(false)
          setExpression('curious', 0, { withMotion: true, emitSparkle: false })
          showToast('正在听你说…（松开或再按快捷键发送）', 0)
          updateAiStatusLabel(aiStatus.value)
          void syncMicCaptureState()
          return
        }
        pttActive.value = false
        spacePttHeld = false
        void syncMicCaptureState()
        updateAiStatusLabel(aiStatus.value)
        syncClickThrough(!petHovered.value && !textInputOpen.value)
        if (payload.reason === 'too-short') {
          showToast('按住再说话哦，时间太短啦（需超过 0.3 秒）', 2200)
        } else if (payload.reason === 'max-duration') {
          showToast('已达 25 秒上限，正在识别…', 2200)
        } else if (payload.reason === 'empty' || payload.reason === 'no-audio') {
          showToast('没听清呢，按住再说一次吧～', 2200)
        } else if (payload.reason === 'not-ready') {
          showToast(payload.message || '语音引擎还在准备中', 2400)
        } else if (payload.reason === 'released') {
          showToast('正在识别…', 1600)
        } else if (payload.reason === 'cancelled' || payload.reason === 'hidden') {
          toastVisible.value = false
        }
      })
    )
  }

  if (typeof window.omni.onWindowVisibility === 'function') {
    unsubscribers.push(
      window.omni.onWindowVisibility((payload) => {
        windowVisible.value = Boolean(!payload || payload.visible !== false)
        if (!windowVisible.value) {
          pttActive.value = false
          spacePttHeld = false
          stopRenderLoop()
        } else {
          ensureRenderLoopRunning()
        }
        void syncMicCaptureState()
      })
    )
  }

  if (typeof window.omni.onThinking === 'function') {
    unsubscribers.push(
      window.omni.onThinking((payload) => {
        if (payload && typeof payload.generation === 'number') {
          if (payload.generation < latestGeneration) return
          latestGeneration = payload.generation
        }
        isThinking = true
        spokeInCurrentTurn = false
        if (!state.isSpeaking) {
          setExpression('curious', 0, { withMotion: true, emitSparkle: false })
          showToast('···', 0)
        }
      })
    )
  }

  if (typeof window.omni.onSpeechPlay === 'function') {
    unsubscribers.push(
      window.omni.onSpeechPlay((payload) => {
        if (payload && typeof payload.generation === 'number') {
          if (payload.generation < latestGeneration) return
          latestGeneration = payload.generation
        }
        if (voiceMode.value === 'muted') return
        if (audioPlayback) audioPlayback.enqueue(payload)
      })
    )
  }

  if (typeof window.omni.onSpeechStop === 'function') {
    unsubscribers.push(
      window.omni.onSpeechStop((payload) => {
        if (payload && typeof payload.generation === 'number' && payload.generation > latestGeneration) {
          latestGeneration = payload.generation
        }
        isThinking = false
        spokeInCurrentTurn = false
        if (audioPlayback) audioPlayback.stop(payload && payload.generation)
        state.isSpeaking = false
        state.activeViseme = 'closed'
        if (payload && payload.reason === 'interrupt') {
          setExpression('neutral', 0, { withMotion: false })
          toastVisible.value = false
        } else if (payload && payload.reason === 'worker-exit') {
          setExpression('neutral', 0, { withMotion: false })
        }
      })
    )
  }

  if (typeof window.omni.onTurnDone === 'function') {
    unsubscribers.push(
      window.omni.onTurnDone((payload) => {
        if (!payload) return
        if (typeof payload.generation === 'number') {
          if (payload.generation < latestGeneration) return
          latestGeneration = payload.generation
        }
        isThinking = false
        const silentTurn = !spokeInCurrentTurn
        spokeInCurrentTurn = false
        if (silentTurn) {
          if (payload.emotion) {
            setExpression(payload.emotion, 0, { withMotion: true, emitSparkle: payload.emotion === 'happy' })
          }
          if (payload.motion) applyMotionHint(payload.motion)
          if (payload.text) showToast(payload.text, 4500)
          return
        }
        if (payload.emotion) {
          setExpression(payload.emotion, 0, { withMotion: false, emitSparkle: payload.emotion === 'happy' })
        }
        if (payload.motion) applyMotionHint(payload.motion)
      })
    )
  }

  if (typeof window.omni.onAiError === 'function') {
    unsubscribers.push(
      window.omni.onAiError((payload) => {
        isThinking = false
        spokeInCurrentTurn = false
        if (!state.isSpeaking) setExpression('neutral', 0, { withMotion: false })
        showToast((payload && payload.message) || '刚才没想好，再跟我说一次好不好？', 5000)
      })
    )
  }

  if (typeof window.omni.onUiAction === 'function') {
    unsubscribers.push(
      window.omni.onUiAction((action) => {
        if (action === 'toggle-mute') setMuted(!micMuted.value)
        else if (action === 'toggle-text-input') {
          if (textInputOpen.value) closeTextInput()
          else void openTextInput()
        }
      })
    )
  }

  if (typeof window.omni.onDaughterUpdated === 'function') {
    unsubscribers.push(
      window.omni.onDaughterUpdated((profile) => {
        applyProfileSettings(profile, { announce: true })
      })
    )
  }

  if (typeof window.omni.getBootstrapState === 'function') {
    window.omni
      .getBootstrapState()
      .then((boot) => {
        if (disposed || !boot) return
        if (boot.daughter) {
          applyProfileSettings(boot.daughter, { announce: false })
        }
        if (boot.ai && boot.ai.status) {
          updateAiStatusLabel(boot.ai.status, boot.ai.lastError)
          void syncMicCaptureState()
        }
      })
      .catch(() => {})
  } else if (typeof window.omni.getAiStatus === 'function') {
    window.omni
      .getAiStatus()
      .then((info) => {
        if (disposed || !info || !info.status) return
        updateAiStatusLabel(info.status, info.lastError)
        void syncMicCaptureState()
      })
      .catch(() => {})
  }
}

function drawHeart(ctx, x, y, size, color, alpha, rot) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  const s = size * 0.55
  ctx.beginPath()
  ctx.moveTo(0, s * 0.35)
  ctx.bezierCurveTo(-s, -s * 0.45, -s * 0.55, -s * 1.15, 0, -s * 0.45)
  ctx.bezierCurveTo(s * 0.55, -s * 1.15, s, -s * 0.45, 0, s * 0.35)
  ctx.fill()
  ctx.restore()
}

function drawStar(ctx, x, y, size, color, alpha, rot) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  const r = size * 0.52
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    ctx.lineTo(Math.cos(a + Math.PI / 4) * r * 0.28, Math.sin(a + Math.PI / 4) * r * 0.28)
  }
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function stepPhysics(dt, tSec) {
  if (state.reactionTimer > 0) {
    state.reactionTimer -= dt
    if (state.reactionTimer <= 0) {
      if (state.baseExpression !== activeExpression.value) {
        beginTransition(state.exprTrans, state.baseExpression)
      }
      activeExpression.value = state.baseExpression
    }
  }

  const trEval = stepTransition(state.exprTrans, dt)
  state.exprFaceAlpha = trEval.faceAlpha
  state.exprBlinkOverlay = trEval.blinkOverlay

  const profile = EXPRESSION_PROFILES[activeExpression.value] || EXPRESSION_PROFILES.neutral
  const kPose = 1 - Math.exp(-dt * 6.5)
  state.exprTilt += (profile.tilt - state.exprTilt) * kPose
  state.exprDipY += (profile.dipY - state.exprDipY) * kPose
  state.breathRate += (profile.breathRate - state.breathRate) * kPose
  state.breathPhase += dt * 2.15 * state.breathRate

  if (state.idleTiltTimer > 0) {
    state.idleTiltTimer -= dt
    if (state.idleTiltTimer <= 0) state.idleTiltTarget = 0
  }
  if (state.reactionTimer <= 0 && !state.isSpeaking) {
    state.idleActionTimer -= dt
    if (state.idleActionTimer <= 0) {
      state.idleActionTimer = 7.0 + Math.random() * 6.0
      if (Math.random() < 0.55) {
        state.idleTiltTarget = (Math.random() > 0.5 ? 1 : -1) * (0.065 + Math.random() * 0.03)
        state.idleTiltTimer = 2.0 + Math.random() * 1.2
        state.ahogeVel += state.idleTiltTarget * 24.0
      } else if (activeExpression.value === 'neutral') {
        setExpression('relaxed', 2.0, { withMotion: true, emitSparkle: false })
      }
    }
  }

  const idleSway = Math.sin(tSec * 1.15) * 0.032 + Math.sin(tSec * 0.55) * 0.018
  const wobble = state.wobbleAmp * Math.sin(state.wobblePhase * 18.0)
  const targetHeadAngle = state.pointerX * 0.13 + idleSway + state.idleTiltTarget + state.exprTilt + wobble
  const prevHeadAngle = state.headAngle
  const accHead = (targetHeadAngle - state.headAngle) * 52.0 - state.headVel * 10.5
  state.headVel += accHead * dt
  state.headAngle += state.headVel * dt

  const targetOffX = state.pointerX * 7.5
  const targetOffY = state.pointerY * 5.0 + state.exprDipY
  state.headOffsetX += (targetOffX - state.headOffsetX) * Math.min(1, dt * 8)
  state.headOffsetY += (targetOffY - state.headOffsetY) * Math.min(1, dt * 8)

  if (state.hopAmp > 0.05) {
    state.hopPhase += dt * 7.8
    state.hopAmp *= Math.exp(-dt * 3.8)
  } else {
    state.hopAmp = 0
  }
  if (state.wobbleAmp > 0.001) {
    state.wobblePhase += dt
    state.wobbleAmp *= Math.exp(-dt * 4.2)
  } else {
    state.wobbleAmp = 0
  }

  const headDelta = (state.headAngle - prevHeadAngle) / Math.max(dt, 0.001)
  const ahogeTarget = Math.sin(tSec * 2.1) * 0.045
  const ahogeForce = (ahogeTarget - state.ahogeAngle) * 165.0 - state.ahogeVel * 8.2 - headDelta * 1.45
  state.ahogeVel += ahogeForce * dt
  state.ahogeAngle = Math.max(-0.55, Math.min(0.55, state.ahogeAngle + state.ahogeVel * dt))

  const eyesAlreadyClosed = activeExpression.value === 'relaxed' || activeExpression.value === 'sleepy'
  if (eyesAlreadyClosed) {
    state.blinkProgress = 0
    state.blinkState = 'idle'
  } else if (state.exprTrans.progress >= 1) {
    if (state.blinkState === 'idle') {
      state.blinkTimer -= dt
      if (state.blinkTimer <= 0) {
        state.blinkState = 'closing'
        state.doubleBlinkQueued = Math.random() < 0.22
      }
    } else if (state.blinkState === 'closing') {
      state.blinkProgress = Math.min(1, state.blinkProgress + dt * 15.0)
      if (state.blinkProgress >= 1) state.blinkState = 'opening'
    } else if (state.blinkState === 'opening') {
      state.blinkProgress = Math.max(0, state.blinkProgress - dt * 11.0)
      if (state.blinkProgress <= 0) {
        if (state.doubleBlinkQueued) {
          state.doubleBlinkQueued = false
          state.blinkState = 'closing'
        } else {
          state.blinkState = 'idle'
          state.blinkTimer = 2.4 + Math.random() * 2.8
        }
      }
    }
  } else if (state.blinkProgress > 0) {
    state.blinkProgress = Math.max(0, state.blinkProgress - dt * 12.0)
  }

  // Real audio-driven lip-sync visemes from TTS WebAudio AnalyserNode
  if (audioPlayback) {
    const sample = audioPlayback.sampleViseme()
    if (sample.speaking) {
      state.activeViseme = sample.viseme
      const targetBlend = sample.viseme === 'closed' ? 0.25 : 1.0
      state.speakBlend += (targetBlend - state.speakBlend) * Math.min(1, dt * 26)
      if (sample.rms > 0.14) {
        state.ahogeVel += Math.sin(tSec * 14) * 0.45
      }
    } else {
      state.speakBlend = Math.max(0, state.speakBlend - dt * 20)
    }
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]
    p.life += dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 28 * dt
    p.alpha = Math.max(0, 1 - p.life / p.maxLife)
    if (p.life >= p.maxLife) state.particles.splice(i, 1)
  }
}

function getDesiredFrameIntervalMs() {
  return computeTargetFrameIntervalMs({
    visible: windowVisible.value,
    documentHidden: typeof document !== 'undefined' ? document.hidden : false,
    isSpeaking: state.isSpeaking,
    hovered: petHovered.value,
    dragging: pointerDown || isDraggingWin,
    pttActive: pttActive.value,
    hasParticles: state.particles.length > 0,
    hopping: state.hopAmp > 0.05,
    wobbling: state.wobbleAmp > 0.001,
    blinking: state.blinkState !== 'idle' || state.blinkProgress > 0.01,
    transitioning: state.exprTrans.progress < 1,
  })
}

function stopRenderLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  if (frameTimer) {
    clearTimeout(frameTimer)
    frameTimer = 0
  }
  lastTime = 0
  lastFrameRenderAt = 0
}

function scheduleNextFrame(now) {
  if (disposed) return
  const intervalMs = getDesiredFrameIntervalMs()
  if (intervalMs === null) {
    stopRenderLoop()
    return
  }
  const elapsed = lastFrameRenderAt ? Math.max(0, now - lastFrameRenderAt) : 0
  const delay = Math.max(0, Math.floor(intervalMs - elapsed - 2))
  if (delay <= 4) {
    rafId = requestAnimationFrame(renderFrame)
  } else {
    frameTimer = window.setTimeout(() => {
      frameTimer = 0
      if (!disposed && !rafId) {
        rafId = requestAnimationFrame(renderFrame)
      }
    }, delay)
  }
}

function ensureRenderLoopRunning() {
  if (disposed || !ready.value || rafId || frameTimer) return
  if (getDesiredFrameIntervalMs() === null) return
  lastTime = 0
  lastFrameRenderAt = 0
  rafId = requestAnimationFrame(renderFrame)
}

function handleVisibilityChange() {
  if (typeof document !== 'undefined' && document.hidden) {
    stopRenderLoop()
  } else {
    ensureRenderLoopRunning()
  }
}

function renderFrame(now) {
  rafId = 0
  if (disposed) return
  if (getDesiredFrameIntervalMs() === null) {
    stopRenderLoop()
    return
  }
  const canvas = canvasRef.value
  if (!canvas || !ready.value || !sprites.body) {
    lastFrameRenderAt = now
    scheduleNextFrame(performance.now())
    return
  }

  const dt = Math.min(0.08, lastTime ? (now - lastTime) * 0.001 : 0.016)
  lastTime = now
  const tSec = now * 0.001

  stepPhysics(dt, tSec)

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const cssW = canvas.clientWidth || window.innerWidth
  const cssH = canvas.clientHeight || window.innerHeight
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
  }

  canvasCtx = canvasCtx || canvas.getContext('2d')
  const ctx = canvasCtx
  if (!ctx) {
    lastFrameRenderAt = now
    scheduleNextFrame(performance.now())
    return
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)

  // Clean button-free desktop framing: room at top for speech bubble, full clean bottom margin
  const padTop = 44
  const padBottom = 10
  const availH = Math.max(120, cssH - padTop - padBottom)
  const availW = Math.max(120, cssW - 12)
  const scale = Math.min(availW / rig.width, availH / rig.height)
  const drawW = rig.width * scale
  const drawH = rig.height * scale
  const baseX = (cssW - drawW) * 0.5
  const baseY = cssH - padBottom - drawH

  state.drawRect = { x: baseX, y: baseY, w: drawW, h: drawH }

  const breath = Math.sin(state.breathPhase)
  const hopY = -Math.abs(Math.sin(state.hopPhase)) * state.hopAmp
  const squash = Math.sin(state.hopPhase * 2.0) * (state.hopAmp / 14) * 0.025
  const bodyScaleX = 1.0 - breath * 0.008 - squash
  const bodyScaleY = 1.0 + breath * 0.011 + squash
  const bodySwayX = Math.sin(tSec * 1.05) * 2.0
  state.lastBodySwayX = bodySwayX
  state.lastHopY = hopY

  const footX = baseX + drawW * 0.5
  const footY = baseY + drawH

  ctx.save()
  const shadowScale = 1 - Math.abs(hopY) * 0.012
  ctx.fillStyle = 'rgba(130, 96, 108, 0.16)'
  ctx.beginPath()
  ctx.ellipse(footX + bodySwayX * 0.5, footY - 8 * scale, 118 * scale * shadowScale, 18 * scale * shadowScale, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.translate(footX + bodySwayX, footY + hopY)
  ctx.scale(bodyScaleX, bodyScaleY)
  ctx.translate(-footX, -footY)

  ctx.drawImage(sprites.body, baseX, baseY, drawW, drawH)

  const neckX = baseX + rig.neckPivot.x * scale
  const neckY = baseY + rig.neckPivot.y * scale
  const headBreathY = -breath * 2.2 * scale

  ctx.save()
  ctx.translate(neckX + state.headOffsetX * scale, neckY + state.headOffsetY * scale + headBreathY)
  ctx.rotate(state.headAngle)
  ctx.translate(-neckX, -neckY)

  // Strict single-head expression draw (swaps behind closed eyelids; zero double-face ghosting)
  const fromImg = sprites.heads[state.exprTrans.from] || sprites.heads.neutral
  const toImg = sprites.heads[state.exprTrans.to] || fromImg
  if (state.exprTrans.to === state.exprTrans.from || state.exprFaceAlpha >= 0.999) {
    if (toImg) ctx.drawImage(toImg, baseX, baseY, drawW, drawH)
  } else if (state.exprFaceAlpha <= 0.001) {
    if (fromImg) ctx.drawImage(fromImg, baseX, baseY, drawW, drawH)
  } else {
    if (fromImg) ctx.drawImage(fromImg, baseX, baseY, drawW, drawH)
    if (toImg) {
      ctx.save()
      ctx.globalAlpha = state.exprFaceAlpha
      ctx.drawImage(toImg, baseX, baseY, drawW, drawH)
      ctx.restore()
    }
  }

  const effectiveBlink = Math.max(state.blinkProgress, state.exprBlinkOverlay)
  if (effectiveBlink > 0.02 && sprites.blink) {
    ctx.save()
    ctx.globalAlpha = effectiveBlink
    ctx.drawImage(sprites.blink, baseX, baseY, drawW, drawH)
    ctx.restore()
  }

  // Crisp single-mouth audio-driven lip-sync viseme overlay
  if (state.speakBlend > 0.04 && sprites.mouths[state.activeViseme]) {
    ctx.save()
    ctx.globalAlpha = state.speakBlend
    ctx.drawImage(sprites.mouths[state.activeViseme], baseX, baseY, drawW, drawH)
    ctx.restore()
  }

  if (sprites.ahoge) {
    const ahogeX = baseX + rig.ahogePivot.x * scale
    const ahogeY = baseY + rig.ahogePivot.y * scale
    ctx.save()
    ctx.translate(ahogeX, ahogeY)
    ctx.rotate(state.ahogeAngle)
    ctx.translate(-ahogeX, -ahogeY)
    ctx.drawImage(sprites.ahoge, baseX, baseY, drawW, drawH)
    ctx.restore()
  }

  ctx.restore()
  ctx.restore()

  for (const p of state.particles) {
    if (p.kind === 'heart') {
      drawHeart(ctx, p.x, p.y, p.size, p.color, p.alpha, p.rot)
    } else {
      drawStar(ctx, p.x, p.y, p.size, p.color, p.alpha, p.rot)
    }
  }

  lastFrameRenderAt = now
  scheduleNextFrame(performance.now())
}

defineExpose({
  setExpression,
  triggerReaction,
})

onMounted(async () => {
  disposed = false
  window.addEventListener('keydown', handleKeydown)
  window.addEventListener('keyup', handleKeyup)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  setupAiBridge()
  try {
    await loadAssets()
    if (!disposed) {
      ensureRenderLoopRunning()
    }
  } catch (err) {
    console.error('[Mochi2DStage] Failed to load 2D assets:', err)
    showToast('2D 立绘加载失败', 4000)
  }
})

onUnmounted(() => {
  disposed = true
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('keyup', handleKeyup)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  stopRenderLoop()
  canvasCtx = null
  hitMask = null
  if (toastTimer) clearTimeout(toastTimer)
  if (echoResumeTimer) clearTimeout(echoResumeTimer)
  for (const off of unsubscribers) {
    if (typeof off === 'function') off()
  }
  unsubscribers = []
  if (micCapture) {
    micCapture.stop()
    micCapture = null
  }
  if (audioPlayback) {
    audioPlayback.dispose()
    audioPlayback = null
  }
})
</script>

<template>
  <div
    class="mochi2d-wrap"
    @mousemove="handlePointerMove"
    @mouseleave="handlePointerLeave"
    @contextmenu.prevent="handleContextMenu"
  >
    <canvas
      ref="canvasRef"
      class="mochi2d-canvas"
      @pointerdown="handlePointerDown"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerUp"
    />

    <div
      class="mochi2d-toast"
      :class="{ visible: toastVisible && statusTip }"
      role="status"
      aria-live="polite"
    >
      {{ statusTip }}
    </div>

    <button
      v-if="voiceMode === 'ptt' && !textInputOpen"
      type="button"
      class="mochi2d-ptt-btn"
      :class="{ visible: petHovered || pttActive, active: pttActive }"
      @mouseenter="syncClickThrough(false); petHovered = true"
      @pointerdown.stop.prevent="beginHoldPtt"
      @pointerup.stop.prevent="endHoldPtt"
      @pointercancel.stop.prevent="endHoldPtt"
    >
      {{ pttActive ? '松开发送…' : `按住说话 (${pttHotkey})` }}
    </button>

    <form v-if="textInputOpen" class="mochi2d-input-bar" @submit.prevent="submitChatText">
      <input
        ref="textInputRef"
        v-model="draftText"
        type="text"
        maxlength="200"
        :placeholder="`跟${daughterName}说点什么…`"
        @keydown.esc.stop="closeTextInput"
      />
    </form>
  </div>
</template>

<style scoped>
.mochi2d-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  user-select: none;
  -webkit-app-region: no-drag;
}

.mochi2d-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: pointer;
  -webkit-app-region: no-drag;
}

.mochi2d-toast {
  position: fixed;
  top: 6px;
  left: 50%;
  transform: translateX(-50%) translateY(-4px);
  max-width: calc(100vw - 44px);
  padding: 4px 10px;
  border-radius: 14px;
  background: rgba(255, 250, 246, 0.94);
  border: 1px solid rgba(255, 183, 197, 0.72);
  box-shadow: 0 6px 16px rgba(94, 68, 71, 0.14);
  backdrop-filter: blur(8px);
  color: #5e4447;
  font-size: 11px;
  line-height: 1.35;
  text-align: center;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s ease, transform 0.2s ease;
  z-index: 14;
}

.mochi2d-toast.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.mochi2d-input-bar {
  position: fixed;
  left: 12px;
  right: 12px;
  bottom: 10px;
  z-index: 18;
  -webkit-app-region: no-drag;
}

.mochi2d-input-bar input {
  width: 100%;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 183, 197, 0.85);
  background: rgba(255, 250, 246, 0.96);
  box-shadow: 0 8px 20px rgba(94, 68, 71, 0.18);
  color: #5e4447;
  font-size: 12px;
  outline: none;
}

.mochi2d-input-bar input::placeholder {
  color: rgba(94, 68, 71, 0.48);
}

.mochi2d-ptt-btn {
  position: fixed;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%) translateY(4px);
  padding: 6px 14px;
  border-radius: 999px;
  border: 1.5px solid rgba(255, 183, 197, 0.88);
  background: rgba(255, 250, 246, 0.94);
  box-shadow: 0 6px 16px rgba(94, 68, 71, 0.16);
  color: #8c4d5b;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.16s ease, transform 0.16s ease, background 0.16s ease;
  z-index: 16;
  -webkit-app-region: no-drag;
}

.mochi2d-ptt-btn.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
  pointer-events: auto;
}

.mochi2d-ptt-btn.active {
  background: linear-gradient(135deg, #ff99b3, #f27999);
  border-color: #f27999;
  color: #fff;
}
</style>
