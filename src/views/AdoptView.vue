<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { createAudioPlayback } from '../utils/audioPlayback.mjs'

const router = useRouter()

const step = ref(1)
const daughterName = ref('小糯米')
const ownerTitle = ref('爸爸')
const inputMode = ref('vad')
const defaultHotkey = ref('Option+Space')
const keyringMode = ref('safeStorage')
const aiInfo = ref({ status: 'booting', tier: 'recommended', llmName: null, lastError: null })

const nameError = ref('')
const ownerError = ref('')
const submitError = ref('')
const submitting = ref(false)
const previewTip = ref('')
const previewing = ref(false)

const micTesting = ref(false)
const micLevel = ref(0)
const micTip = ref('')

const OWNER_PRESETS = ['爸爸', '妈妈', '哥哥', '姐姐']
const PORTRAIT_URL = './mochi-2d/bust/expr_happy.png'

let audioPlayback = null
let unsubscribers = []
let micStream = null
let micCtx = null
let micRaf = 0
let micStopTimer = 0
let disposed = false

const nameLen = computed(() => Array.from(daughterName.value.trim()).length)
const ownerLen = computed(() => Array.from(ownerTitle.value.trim()).length)

const tierLabel = computed(() => {
  const tier = aiInfo.value && aiInfo.value.tier
  const llm = aiInfo.value && aiInfo.value.llmName
  if (tier === 'low-spec') {
    return `低配档${llm ? ` · ${llm}` : '（推荐 Qwen3-1.7B）'}`
  }
  return `推荐档${llm ? ` · ${llm}` : '（推荐 Qwen3-4B）'}`
})

const aiStatusLabel = computed(() => {
  const s = aiInfo.value && aiInfo.value.status
  if (s === 'ready') return '语音大脑已就绪'
  if (s === 'missing-models') return '暂未检测到本地模型文件'
  if (s === 'restarting') return '语音大脑正在恢复中…'
  if (s === 'error') return aiInfo.value.lastError || '语音大脑暂不可用'
  return '正在唤醒本地语音大脑…'
})

const keyringLabel = computed(() =>
  keyringMode.value === 'safeStorage'
    ? '系统钥匙串托管密钥 + AES-256-GCM 字段加密'
    : '本机受限密钥文件 + AES-256-GCM 字段加密'
)

function countChars(str) {
  return Array.from(String(str || '')).length
}

function validateFieldLocal(raw, label, max) {
  const trimmed = String(raw || '').trim()
  const len = countChars(trimmed)
  if (len < 1) return `请输入${label}`
  if (len > max) return `${label}请控制在 ${max} 个字以内呀`
  if (!/[\u4e00-\u9fa5a-zA-Z0-9]/.test(trimmed)) return `${label}不能只用符号或空格哦`
  return ''
}

function goToStep2() {
  submitError.value = ''
  step.value = 2
}

function goToStep3() {
  nameError.value = validateFieldLocal(daughterName.value, '女儿名字', 12)
  ownerError.value = validateFieldLocal(ownerTitle.value, '你的称呼', 10)
  if (nameError.value || ownerError.value) return
  submitError.value = ''
  step.value = 3
}

function goBack() {
  submitError.value = ''
  if (step.value > 1) step.value -= 1
}

function pickOwnerPreset(preset) {
  ownerTitle.value = preset
  ownerError.value = ''
}

async function handlePreviewVoice() {
  nameError.value = validateFieldLocal(daughterName.value, '女儿名字', 12)
  ownerError.value = validateFieldLocal(ownerTitle.value, '你的称呼', 10)
  if (nameError.value || ownerError.value) return

  previewTip.value = ''
  previewing.value = true
  try {
    if (window.omni && typeof window.omni.previewVoice === 'function') {
      const res = await window.omni.previewVoice({
        name: daughterName.value.trim(),
        ownerTitle: ownerTitle.value.trim(),
      })
      if (res && !res.ok) {
        previewTip.value = res.message || '语音引擎还在准备中，稍后再试听哦'
        previewing.value = false
      } else {
        previewTip.value = '正在播放招呼语…'
      }
    } else {
      previewTip.value = '当前环境不支持声音试听'
      previewing.value = false
    }
  } catch {
    previewTip.value = '试听暂时不可用，仍可继续领养'
    previewing.value = false
  }
}

function stopMicTest() {
  if (micStopTimer) {
    clearTimeout(micStopTimer)
    micStopTimer = 0
  }
  if (micRaf) {
    cancelAnimationFrame(micRaf)
    micRaf = 0
  }
  if (micStream) {
    for (const track of micStream.getTracks()) track.stop()
    micStream = null
  }
  if (micCtx) {
    micCtx.close().catch(() => {})
    micCtx = null
  }
  micTesting.value = false
  micLevel.value = 0
}

async function handleTestMic() {
  stopMicTest()
  micTip.value = ''

  if (window.omni && typeof window.omni.requestMicPermission === 'function') {
    const perm = await window.omni.requestMicPermission().catch(() => ({ granted: false }))
    if (!perm || !perm.granted) {
      inputMode.value = 'muted'
      micTip.value = '未获得麦克风权限，已帮你切到「仅文字模式」，稍后也可以在设置里再开启。'
      return
    }
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    inputMode.value = 'muted'
    micTip.value = '未检测到可用麦克风，已切到「仅文字模式」。'
    return
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    if (disposed) {
      for (const track of stream.getTracks()) track.stop()
      return
    }
    micStream = stream
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    const ctx = new AudioCtx()
    micCtx = ctx
    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 256
    source.connect(analyser)
    const data = new Uint8Array(analyser.frequencyBinCount)

    micTesting.value = true
    micTip.value = '请轻声说句话，正在检测音量（2 秒）…'

    const tick = () => {
      if (!micTesting.value || disposed) return
      analyser.getByteFrequencyData(data)
      let sum = 0
      for (let i = 0; i < data.length; i++) sum += data[i]
      const avg = sum / Math.max(data.length, 1)
      micLevel.value = Math.min(100, Math.round((avg / 96) * 100))
      micRaf = requestAnimationFrame(tick)
    }
    tick()

    micStopTimer = window.setTimeout(() => {
      stopMicTest()
      micTip.value = '麦克风检测完成，可以随时和她聊啦！'
    }, 2000)
  } catch {
    stopMicTest()
    inputMode.value = 'muted'
    micTip.value = '无法打开麦克风，已切到「仅文字模式」，不影响完成领养。'
  }
}

async function handleAdopt() {
  if (submitting.value) return
  stopMicTest()
  nameError.value = validateFieldLocal(daughterName.value, '女儿名字', 12)
  ownerError.value = validateFieldLocal(ownerTitle.value, '你的称呼', 10)
  if (nameError.value || ownerError.value) {
    step.value = 2
    return
  }

  submitting.value = true
  submitError.value = ''
  try {
    if (!window.omni || typeof window.omni.adoptDaughter !== 'function') {
      submitError.value = '桌面桥接未就绪，请重启应用重试'
      return
    }
    const res = await window.omni.adoptDaughter({
      name: daughterName.value.trim(),
      ownerTitle: ownerTitle.value.trim(),
      inputMode: inputMode.value,
      hotkey: defaultHotkey.value,
    })
    if (!res || !res.ok) {
      const msg = (res && res.message) || '领养保存失败，请检查输入后再试'
      if (res && res.field === 'name') {
        nameError.value = msg
        step.value = 2
      } else if (res && res.field === 'ownerTitle') {
        ownerError.value = msg
        step.value = 2
      } else {
        submitError.value = msg
      }
      return
    }
    await router.replace('/')
  } catch {
    submitError.value = '领养保存遇到了一点小问题，请重试'
  } finally {
    submitting.value = false
  }
}

function handleQuit() {
  if (window.omni && typeof window.omni.quitApp === 'function') {
    void window.omni.quitApp()
  }
}

onMounted(async () => {
  disposed = false
  audioPlayback = createAudioPlayback({
    onSentenceStart: () => {
      previewing.value = true
    },
    onIdle: () => {
      previewing.value = false
      if (previewTip.value === '正在播放招呼语…') {
        previewTip.value = '试听完成，喜欢这个声音吗？'
      }
    },
  })

  if (!window.omni) return

  if (typeof window.omni.onAiStatus === 'function') {
    unsubscribers.push(
      window.omni.onAiStatus((payload) => {
        if (!payload) return
        aiInfo.value = { ...aiInfo.value, ...payload }
      })
    )
  }
  if (typeof window.omni.onSpeechPlay === 'function') {
    unsubscribers.push(
      window.omni.onSpeechPlay((payload) => {
        if (audioPlayback) audioPlayback.enqueue(payload)
      })
    )
  }
  if (typeof window.omni.onSpeechStop === 'function') {
    unsubscribers.push(
      window.omni.onSpeechStop((payload) => {
        if (audioPlayback) audioPlayback.stop(payload && payload.generation)
      })
    )
  }

  try {
    const boot = await window.omni.getBootstrapState()
    if (disposed || !boot) return
    if (boot.status === 'ready' && boot.daughter) {
      await router.replace('/')
      return
    }
    if (boot.ai) aiInfo.value = { ...aiInfo.value, ...boot.ai }
    if (boot.keyringMode) keyringMode.value = boot.keyringMode
    if (boot.defaultHotkey) defaultHotkey.value = boot.defaultHotkey
  } catch {
    // Keep defaults
  }
})

onUnmounted(() => {
  disposed = true
  stopMicTest()
  for (const off of unsubscribers) {
    if (typeof off === 'function') off()
  }
  unsubscribers = []
  if (audioPlayback) {
    audioPlayback.dispose()
    audioPlayback = null
  }
})
</script>

<template>
  <div class="adopt-shell">
    <div class="adopt-card">
      <header class="adopt-header">
        <div class="adopt-brand">
          <span class="adopt-badge">领养向导</span>
          <span class="adopt-step-text">第 {{ step }} / 3 步</span>
        </div>
        <button type="button" class="adopt-close" aria-label="退出 Omni Mate" @click="handleQuit">×</button>
      </header>

      <div class="adopt-dots" aria-hidden="true">
        <span :class="{ active: step >= 1 }"></span>
        <span :class="{ active: step >= 2 }"></span>
        <span :class="{ active: step >= 3 }"></span>
      </div>

      <section v-if="step === 1" class="adopt-body">
        <div class="adopt-portrait-wrap">
          <img :src="PORTRAIT_URL" alt="小糯米预览" class="adopt-portrait" />
        </div>
        <h1 class="adopt-title">你好呀，准备好领养她了吗？</h1>
        <p class="adopt-desc">她是一个只住在你电脑本机上的软萌 AI 女儿，所有的对话和回忆都会加密留在你的设备里。</p>

        <div class="info-list">
          <div class="info-row">
            <span class="info-label">硬件档位</span>
            <span class="info-value">{{ tierLabel }}</span>
          </div>
          <div class="info-row">
            <span class="info-label">语音引擎</span>
            <span class="info-value" :class="{ ok: aiInfo.status === 'ready', warn: aiInfo.status === 'missing-models' || aiInfo.status === 'error' }">
              {{ aiStatusLabel }}
            </span>
          </div>
          <div class="info-row">
            <span class="info-label">本机加密</span>
            <span class="info-value">{{ keyringLabel }}</span>
          </div>
        </div>

        <button
          v-if="aiInfo.status === 'missing-models'"
          type="button"
          class="btn-soft"
          @click="router.replace('/models')"
        >
          查看缺失模型与选择目录
        </button>

        <footer class="adopt-footer single">
          <button type="button" class="btn-primary" @click="goToStep2">开始领养</button>
        </footer>
      </section>

      <section v-else-if="step === 2" class="adopt-body">
        <div class="adopt-portrait-sm">
          <img :src="PORTRAIT_URL" alt="女儿头像" />
          <div>
            <h2>给她取个好听的名字吧</h2>
            <p class="adopt-sub">以后她会每天用这个名字回应你。</p>
          </div>
        </div>

        <label class="field">
          <div class="field-head">
            <span>女儿名字</span>
            <span class="counter">{{ nameLen }} / 12</span>
          </div>
          <input
            v-model="daughterName"
            type="text"
            maxlength="20"
            placeholder="例如：小糯米"
            @input="nameError = ''"
          />
          <p v-if="nameError" class="field-error">{{ nameError }}</p>
        </label>

        <div class="field">
          <div class="field-head">
            <span>你希望她怎么称呼你？</span>
            <span class="counter">{{ ownerLen }} / 10</span>
          </div>
          <div class="chip-row">
            <button
              v-for="preset in OWNER_PRESETS"
              :key="preset"
              type="button"
              class="chip"
              :class="{ active: ownerTitle === preset }"
              @click="pickOwnerPreset(preset)"
            >
              {{ preset }}
            </button>
          </div>
          <input
            v-model="ownerTitle"
            type="text"
            maxlength="16"
            placeholder="或输入自定义称呼"
            @input="ownerError = ''"
          />
          <p v-if="ownerError" class="field-error">{{ ownerError }}</p>
        </div>

        <div class="preview-box">
          <button type="button" class="btn-soft" :disabled="previewing" @click="handlePreviewVoice">
            {{ previewing ? '播放中…' : '试听她的声音' }}
          </button>
          <span v-if="previewTip" class="preview-tip">{{ previewTip }}</span>
        </div>

        <footer class="adopt-footer">
          <button type="button" class="btn-secondary" @click="goBack">上一步</button>
          <button type="button" class="btn-primary" @click="goToStep3">下一步</button>
        </footer>
      </section>

      <section v-else class="adopt-body">
        <h2 class="step-heading">选择你们最舒服的聊天方式</h2>
        <p class="adopt-sub">默认快捷键提示：<strong>{{ defaultHotkey }}</strong>（随时可按 Cmd/Ctrl+K 打字）。</p>

        <div class="mode-list">
          <label class="mode-card" :class="{ selected: inputMode === 'vad' }">
            <input v-model="inputMode" type="radio" value="vad" />
            <div>
              <strong>持续监听（VAD，默认推荐）</strong>
              <p>开口说话她就会自动听，说话期间暂停收音防回声。</p>
            </div>
          </label>
          <label class="mode-card" :class="{ selected: inputMode === 'ptt' }">
            <input v-model="inputMode" type="radio" value="ptt" />
            <div>
              <strong>按住说话（PTT）</strong>
              <p>按住桌宠底部话筒或按全局快捷键说话，防环境误触发，短按 &lt; 0.3 秒自动忽略。</p>
            </div>
          </label>
          <label class="mode-card" :class="{ selected: inputMode === 'muted' }">
            <input v-model="inputMode" type="radio" value="muted" />
            <div>
              <strong>仅文字 / 静音模式</strong>
              <p>不开启麦克风，安静地通过文字气泡陪着你。</p>
            </div>
          </label>
        </div>

        <div class="mic-box">
          <button type="button" class="btn-soft" :disabled="micTesting" @click="handleTestMic">
            {{ micTesting ? '正在检测…' : '检测麦克风（2 秒音量条）' }}
          </button>
          <div class="meter-track" aria-label="麦克风音量">
            <div class="meter-fill" :style="{ width: `${micLevel}%` }"></div>
          </div>
          <p v-if="micTip" class="mic-tip">{{ micTip }}</p>
        </div>

        <p v-if="submitError" class="field-error submit-err">{{ submitError }}</p>

        <footer class="adopt-footer">
          <button type="button" class="btn-secondary" @click="goBack">上一步</button>
          <button type="button" class="btn-primary" :disabled="submitting" @click="handleAdopt">
            {{ submitting ? '保存中…' : '完成领养，去见她' }}
          </button>
        </footer>
      </section>
    </div>
  </div>
</template>

<style scoped>
.adopt-shell {
  width: 100%;
  height: 100%;
  padding: 10px;
  display: flex;
  align-items: stretch;
  justify-content: center;
  background: transparent;
}

.adopt-card {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px 22px 20px;
  border-radius: 22px;
  border: 1.5px solid rgba(255, 183, 197, 0.85);
  background: rgba(255, 250, 246, 0.96);
  backdrop-filter: blur(16px);
  box-shadow: 0 18px 40px rgba(94, 68, 71, 0.18);
  color: #5e4447;
  overflow: hidden;
}

.adopt-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  -webkit-app-region: drag;
  padding-bottom: 8px;
}

.adopt-brand {
  display: flex;
  align-items: center;
  gap: 8px;
}

.adopt-badge {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 183, 197, 0.3);
  color: #b4576c;
  font-size: 11px;
  font-weight: 700;
}

.adopt-step-text {
  font-size: 12px;
  color: rgba(94, 68, 71, 0.65);
}

.adopt-close {
  -webkit-app-region: no-drag;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: 1px solid rgba(255, 183, 197, 0.65);
  background: rgba(255, 255, 255, 0.8);
  color: #8c666b;
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
  display: grid;
  place-items: center;
}

.adopt-close:hover {
  background: #ffe3e9;
  color: #b4435c;
}

.adopt-dots {
  display: flex;
  gap: 6px;
  margin-bottom: 12px;
}

.adopt-dots span {
  flex: 1;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 183, 197, 0.3);
  transition: background 0.2s ease;
}

.adopt-dots span.active {
  background: #ff8fa8;
}

.adopt-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.adopt-portrait-wrap {
  display: flex;
  justify-content: center;
  margin-top: 2px;
}

.adopt-portrait {
  width: 156px;
  height: 156px;
  object-fit: contain;
  border-radius: 999px;
  background: radial-gradient(circle at 50% 60%, #ffeef2 0%, rgba(255, 243, 232, 0.4) 72%);
  border: 2px solid rgba(255, 183, 197, 0.65);
}

.adopt-title {
  margin: 0;
  font-size: 19px;
  text-align: center;
  color: #5e4447;
}

.adopt-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  text-align: center;
  color: rgba(94, 68, 71, 0.78);
}

.info-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(255, 183, 197, 0.45);
}

.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}

.info-label {
  color: rgba(94, 68, 71, 0.62);
  flex-shrink: 0;
}

.info-value {
  text-align: right;
  font-weight: 600;
  color: #5e4447;
}

.info-value.ok {
  color: #3f8a5f;
}

.info-value.warn {
  color: #c25c42;
}

.adopt-portrait-sm {
  display: flex;
  align-items: center;
  gap: 12px;
}

.adopt-portrait-sm img {
  width: 68px;
  height: 68px;
  border-radius: 999px;
  object-fit: contain;
  background: #ffeef2;
  border: 1.5px solid rgba(255, 183, 197, 0.75);
}

.adopt-portrait-sm h2,
.step-heading {
  margin: 0;
  font-size: 17px;
  color: #5e4447;
}

.adopt-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: rgba(94, 68, 71, 0.68);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-head {
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  font-weight: 600;
}

.counter {
  font-size: 11px;
  font-weight: 500;
  color: rgba(94, 68, 71, 0.52);
}

.field input {
  width: 100%;
  padding: 9px 12px;
  border-radius: 12px;
  border: 1.5px solid rgba(255, 183, 197, 0.75);
  background: #fff;
  color: #5e4447;
  font-size: 13.5px;
  outline: none;
}

.field input:focus {
  border-color: #f07d9b;
  box-shadow: 0 0 0 3px rgba(255, 143, 168, 0.18);
}

.field-error {
  margin: 0;
  font-size: 11.5px;
  color: #cc445c;
}

.submit-err {
  text-align: center;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chip {
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 183, 197, 0.75);
  background: rgba(255, 255, 255, 0.85);
  color: #7c565c;
  font-size: 12px;
  cursor: pointer;
}

.chip.active {
  background: #ff99b3;
  border-color: #ff99b3;
  color: #fff;
  font-weight: 600;
}

.preview-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.7);
  border: 1px solid rgba(255, 183, 197, 0.45);
}

.preview-tip {
  font-size: 12px;
  color: rgba(94, 68, 71, 0.74);
}

.mode-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mode-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  border: 1.5px solid rgba(255, 183, 197, 0.5);
  background: rgba(255, 255, 255, 0.75);
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.mode-card.selected {
  border-color: #f07d9b;
  background: #fff4f6;
}

.mode-card input {
  margin-top: 3px;
  accent-color: #f07d9b;
}

.mode-card strong {
  display: block;
  font-size: 13px;
  color: #5e4447;
}

.mode-card p {
  margin: 2px 0 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: rgba(94, 68, 71, 0.7);
}

.mic-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(255, 183, 197, 0.45);
}

.meter-track {
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: rgba(255, 183, 197, 0.28);
  overflow: hidden;
}

.meter-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #ffb7c5, #ff7e9e);
  transition: width 0.08s linear;
}

.mic-tip {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: rgba(94, 68, 71, 0.76);
}

.adopt-footer {
  margin-top: auto;
  padding-top: 10px;
  display: flex;
  gap: 10px;
}

.adopt-footer.single {
  justify-content: center;
}

.btn-primary,
.btn-secondary,
.btn-soft {
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.12s ease, opacity 0.12s ease, background 0.15s ease;
}

.btn-primary {
  flex: 1.4;
  padding: 10px 16px;
  border: 0;
  background: linear-gradient(135deg, #ff99b3, #f27999);
  color: #fff;
  box-shadow: 0 8px 18px rgba(242, 121, 153, 0.28);
}

.btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, #ff8ba8, #ea6a8c);
}

.btn-secondary {
  flex: 1;
  padding: 10px 14px;
  border: 1px solid rgba(255, 183, 197, 0.85);
  background: #fff;
  color: #7c565c;
}

.btn-soft {
  padding: 6px 14px;
  border: 1px solid rgba(255, 183, 197, 0.85);
  background: #fff0f4;
  color: #b44f67;
  font-size: 12px;
  align-self: flex-start;
}

.btn-primary:disabled,
.btn-soft:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}
</style>
