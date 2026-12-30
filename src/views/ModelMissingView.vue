<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'

const verification = ref(null)
const checking = ref(false)
const tip = ref('')
const tipError = ref(false)

let unsubscribers = []
let disposed = false

const missingCount = computed(() =>
  verification.value && Array.isArray(verification.value.missingItems)
    ? verification.value.missingItems.length
    : 0
)

const corruptedCount = computed(() =>
  verification.value && Array.isArray(verification.value.corruptedItems)
    ? verification.value.corruptedItems.length
    : 0
)

const summaryTitle = computed(() => {
  if (!verification.value) return '正在检查本地模型文件…'
  if (verification.value.ok) return '所有本地模型校验通过！'
  const parts = []
  if (missingCount.value > 0) parts.push(`缺少 ${missingCount.value} 项文件`)
  if (corruptedCount.value > 0) parts.push(`${corruptedCount.value} 项文件损坏或校验不通过`)
  return `本地模型未就绪：${parts.join('，')}`
})

const tierLabel = computed(() => {
  if (!verification.value) return '—'
  return verification.value.tier === 'low-spec' ? '低配档（优先 Qwen3-1.7B）' : '推荐档（优先 Qwen3-4B）'
})

const items = computed(() =>
  verification.value && Array.isArray(verification.value.items) ? verification.value.items : []
)

function statusBadgeText(item) {
  if (!item.required && item.status !== 'ok') return '已改用外部 API'
  if (item.status === 'ok') return item.fromCache ? '已校验 (缓存)' : '已校验'
  if (item.status === 'corrupted') return '已损坏'
  return '缺失'
}

function statusBadgeClass(item) {
  if (!item.required && item.status !== 'ok') return 'optional'
  return item.status
}

async function fetchVerification() {
  if (!window.omni || typeof window.omni.getModelVerification !== 'function') return
  checking.value = true
  try {
    const res = await window.omni.getModelVerification()
    if (!disposed && res && res.verification) {
      verification.value = res.verification
    }
  } finally {
    checking.value = false
  }
}

async function handleSelectDir() {
  if (checking.value || !window.omni || typeof window.omni.selectModelDirectory !== 'function') return
  tip.value = ''
  tipError.value = false
  checking.value = true
  try {
    const res = await window.omni.selectModelDirectory()
    if (disposed || !res || res.canceled) return
    if (res.verification) verification.value = res.verification
    if (res.verification && res.verification.ok) {
      tip.value = '目录校验通过，正在启动语音大脑…'
    } else {
      tip.value = '已切换目录，但仍有文件缺失或未通过校验，请核对下方列表。'
      tipError.value = true
    }
  } catch {
    tip.value = '读取所选目录时遇到问题，请重试。'
    tipError.value = true
  } finally {
    checking.value = false
  }
}

async function handleRecheck() {
  if (checking.value || !window.omni || typeof window.omni.recheckModels !== 'function') return
  tip.value = ''
  tipError.value = false
  checking.value = true
  try {
    const res = await window.omni.recheckModels({ force: true })
    if (disposed || !res) return
    if (res.verification) verification.value = res.verification
    if (res.verification && res.verification.ok) {
      tip.value = '重新校验通过，正在进入应用…'
    } else {
      tip.value = '仍存在缺失或校验不通过的文件，请补齐后再试。'
      tipError.value = true
    }
  } catch {
    tip.value = '校验过程出错，请稍后再试。'
    tipError.value = true
  } finally {
    checking.value = false
  }
}

async function handleResetDir() {
  if (checking.value || !window.omni || typeof window.omni.resetModelDirectory !== 'function') return
  tip.value = ''
  tipError.value = false
  checking.value = true
  try {
    const res = await window.omni.resetModelDirectory()
    if (!disposed && res && res.verification) {
      verification.value = res.verification
      tip.value = res.verification.ok ? '已恢复默认目录并通过校验。' : '已恢复默认目录，请核对下方缺失项。'
      tipError.value = !res.verification.ok
    }
  } finally {
    checking.value = false
  }
}

function handleOpenLlmSettings() {
  if (window.omni && typeof window.omni.openLlmSettings === 'function') {
    void window.omni.openLlmSettings()
  }
}

function handleQuit() {
  if (window.omni && typeof window.omni.quitApp === 'function') {
    void window.omni.quitApp()
  }
}

onMounted(async () => {
  disposed = false
  if (window.omni && typeof window.omni.onModelVerification === 'function') {
    unsubscribers.push(
      window.omni.onModelVerification((payload) => {
        if (!disposed && payload) verification.value = payload
      })
    )
  }
  await fetchVerification()
})

onUnmounted(() => {
  disposed = true
  for (const off of unsubscribers) {
    if (typeof off === 'function') off()
  }
  unsubscribers = []
})
</script>

<template>
  <div class="models-shell">
    <div class="models-card">
      <header class="models-header">
        <div class="models-brand">
          <span class="models-badge">模型准备引导</span>
          <span class="tier-pill">{{ tierLabel }}</span>
        </div>
        <button type="button" class="close-btn" aria-label="退出 Omni Mate" @click="handleQuit">×</button>
      </header>

      <div class="hero">
        <h1>{{ summaryTitle }}</h1>
        <p class="desc">
          为了保证隐私与可用性，Omni Mate 会在启动前校验本地模型文件完整性（文件大小与 SHA256），校验未通过前已安全暂停加载。
        </p>
        <p v-if="verification && verification.modelDir" class="dir-line" :title="verification.modelDir">
          当前目录：<code>{{ verification.modelDir }}</code>
        </p>
      </div>

      <p v-if="tip" class="tip-bar" :class="{ err: tipError }">{{ tip }}</p>

      <ul class="file-list">
        <li v-for="item in items" :key="item.key + ':' + item.relativePath" class="file-item" :class="statusBadgeClass(item)">
          <div class="item-top">
            <strong>{{ item.displayName }}</strong>
            <span class="status-badge" :class="statusBadgeClass(item)">{{ statusBadgeText(item) }}</span>
          </div>
          <div class="item-meta">
            <span class="rel-path" :title="item.relativePath">{{ item.relativePath }}</span>
            <span class="size-tag">{{ item.expectedSizeLabel }}</span>
          </div>
          <div v-if="item.reason && item.required" class="item-reason">{{ item.reason }}</div>
          <div v-if="item.expectedSha256" class="item-hash" :title="item.expectedSha256">
            预期 SHA256：<code>{{ item.expectedSha256.slice(0, 12) }}…</code>
          </div>
        </li>
      </ul>

      <footer class="actions">
        <button type="button" class="btn-primary" :disabled="checking" @click="handleSelectDir">
          选择本地模型文件夹
        </button>
        <button type="button" class="btn-soft" :disabled="checking" @click="handleRecheck">
          {{ checking ? '校验中…' : '重新校验' }}
        </button>
        <button
          v-if="verification && verification.customModelDir"
          type="button"
          class="btn-link"
          :disabled="checking"
          @click="handleResetDir"
        >
          恢复默认目录
        </button>
        <button type="button" class="btn-link" @click="handleOpenLlmSettings">
          使用自定义大模型 API…
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.models-shell {
  width: 100%;
  height: 100%;
  padding: 10px;
  display: flex;
  background: transparent;
}

.models-card {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 20px 18px;
  border-radius: 22px;
  border: 1.5px solid rgba(255, 183, 197, 0.88);
  background: rgba(255, 250, 246, 0.97);
  backdrop-filter: blur(16px);
  box-shadow: 0 18px 40px rgba(94, 68, 71, 0.2);
  color: #5e4447;
  overflow: hidden;
}

.models-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  -webkit-app-region: drag;
}

.models-brand {
  display: flex;
  align-items: center;
  gap: 8px;
}

.models-badge {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 183, 197, 0.34);
  color: #b4576c;
  font-size: 11px;
  font-weight: 700;
}

.tier-pill {
  font-size: 11px;
  color: rgba(94, 68, 71, 0.68);
}

.close-btn {
  -webkit-app-region: no-drag;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: 1px solid rgba(255, 183, 197, 0.65);
  background: rgba(255, 255, 255, 0.85);
  color: #8c666b;
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}

.hero h1 {
  margin: 0 0 4px;
  font-size: 17px;
}

.desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: rgba(94, 68, 71, 0.76);
}

.dir-line {
  margin: 6px 0 0;
  font-size: 11px;
  color: rgba(94, 68, 71, 0.65);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dir-line code,
.item-hash code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  background: rgba(94, 68, 71, 0.06);
  padding: 1px 5px;
  border-radius: 6px;
}

.tip-bar {
  margin: 0;
  padding: 7px 10px;
  border-radius: 10px;
  font-size: 12px;
  background: rgba(63, 138, 95, 0.12);
  color: #2f704a;
}

.tip-bar.err {
  background: rgba(217, 76, 103, 0.12);
  color: #b4344e;
}

.file-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 0 2px 0 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.file-item {
  padding: 9px 12px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid rgba(255, 183, 197, 0.5);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.file-item.missing {
  border-color: rgba(235, 152, 68, 0.65);
  background: #fffaf3;
}

.file-item.corrupted {
  border-color: rgba(217, 76, 103, 0.65);
  background: #fff4f6;
}

.file-item.ok {
  border-color: rgba(88, 168, 120, 0.45);
}

.item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}

.status-badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
}

.status-badge.ok {
  background: rgba(63, 138, 95, 0.14);
  color: #2f704a;
}

.status-badge.missing {
  background: rgba(235, 152, 68, 0.2);
  color: #a15a14;
}

.status-badge.corrupted {
  background: rgba(217, 76, 103, 0.16);
  color: #b4344e;
}

.status-badge.optional {
  background: rgba(94, 68, 71, 0.08);
  color: rgba(94, 68, 71, 0.62);
}

.item-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: rgba(94, 68, 71, 0.68);
}

.rel-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.size-tag {
  flex-shrink: 0;
  font-weight: 600;
}

.item-reason {
  font-size: 11px;
  color: #b4344e;
}

.item-hash {
  font-size: 10.5px;
  color: rgba(94, 68, 71, 0.56);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 6px;
}

.btn-primary,
.btn-soft,
.btn-link {
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.btn-primary {
  flex: 1.3;
  min-width: 170px;
  padding: 9px 14px;
  border: 0;
  background: linear-gradient(135deg, #ff99b3, #f27999);
  color: #fff;
}

.btn-soft {
  flex: 0.9;
  min-width: 100px;
  padding: 9px 12px;
  border: 1px solid rgba(255, 183, 197, 0.85);
  background: #fff0f4;
  color: #b44f67;
}

.btn-link {
  border: 0;
  background: transparent;
  color: #9e5a6a;
  font-size: 11.5px;
  padding: 4px 6px;
  text-decoration: underline;
}

.btn-primary:disabled,
.btn-soft:disabled,
.btn-link:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
