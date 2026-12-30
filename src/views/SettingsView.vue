<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'

const activeTab = ref('profile')
const PORTRAIT_URL = './mochi-2d/bust/expr_happy.png'
const profile = ref(null)
const aiInfo = ref({ tier: 'recommended', llmName: null, status: 'booting' })
const keyringMode = ref('safeStorage')

const formName = ref('')
const formOwnerTitle = ref('')
const formInputMode = ref('vad')
const formHotkey = ref('Option+Space')
const bossKeyLabel = ref('Cmd/Ctrl+Shift+H')
const saving = ref(false)
const saveError = ref('')
const saveSuccess = ref('')
const shortcutWarn = ref('')

const HOTKEY_PRESETS = ['Option+Space', 'Ctrl+Space', 'Alt+Shift+Space', 'CmdOrCtrl+Shift+Space']

const historyItems = ref([])
const historyTotal = ref(0)
const loadingHistory = ref(false)
const confirmingClear = ref(false)
const clearing = ref(false)
const clearTip = ref('')

const modelVerification = ref(null)
const openSourceNotices = ref([])
const checkingModels = ref(false)
const modelActionTip = ref('')
const modelActionError = ref(false)

let unsubscribers = []
let disposed = false

const adoptedDateText = computed(() => {
  if (!profile.value || !profile.value.adoptedAt) return '—'
  return new Date(profile.value.adoptedAt).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
})

const encryptionLabel = computed(() =>
  keyringMode.value === 'safeStorage'
    ? 'safeStorage + AES-256-GCM'
    : 'local-fallback + AES-256-GCM'
)

const modelSummary = computed(() => {
  const tier = aiInfo.value && aiInfo.value.tier === 'low-spec' ? '低配档' : '推荐档'
  const name = aiInfo.value && aiInfo.value.llmName ? aiInfo.value.llmName : '本地默认模型'
  return `${tier} · ${name}`
})

function syncProfileForm(p) {
  profile.value = p
  if (!p) return
  formName.value = p.name || ''
  formOwnerTitle.value = p.ownerTitle || ''
  formInputMode.value = p.inputMode || 'vad'
  formHotkey.value = p.hotkey || 'Option+Space'
}

function formatTime(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

async function loadBootstrap() {
  if (!window.omni || typeof window.omni.getBootstrapState !== 'function') return
  const boot = await window.omni.getBootstrapState()
  if (disposed || !boot) return
  syncProfileForm(boot.daughter || null)
  if (boot.ai) aiInfo.value = boot.ai
  if (boot.keyringMode) keyringMode.value = boot.keyringMode
  if (boot.bossKeyLabel) bossKeyLabel.value = boot.bossKeyLabel
  if (boot.defaultHotkey && !formHotkey.value) formHotkey.value = boot.defaultHotkey
  if (boot.modelVerification) modelVerification.value = boot.modelVerification
  if (Array.isArray(boot.openSourceNotices)) openSourceNotices.value = boot.openSourceNotices
}

async function loadModelVerification() {
  if (!window.omni || typeof window.omni.getModelVerification !== 'function') return
  const res = await window.omni.getModelVerification()
  if (disposed || !res || !res.verification) return
  modelVerification.value = res.verification
  if (Array.isArray(res.verification.openSourceNotices) && res.verification.openSourceNotices.length > 0) {
    openSourceNotices.value = res.verification.openSourceNotices
  }
}

async function handleSelectModelDir() {
  if (checkingModels.value || !window.omni || typeof window.omni.selectModelDirectory !== 'function') return
  checkingModels.value = true
  modelActionTip.value = ''
  modelActionError.value = false
  try {
    const res = await window.omni.selectModelDirectory()
    if (disposed || !res || res.canceled) return
    if (res.verification) modelVerification.value = res.verification
    modelActionTip.value = res.verification && res.verification.ok
      ? '目录已更新且校验通过。'
      : '目录已更新，但仍有文件缺失或未通过校验。'
    modelActionError.value = !(res.verification && res.verification.ok)
  } finally {
    checkingModels.value = false
  }
}

async function handleForceRecheckModels() {
  if (checkingModels.value || !window.omni || typeof window.omni.recheckModels !== 'function') return
  checkingModels.value = true
  modelActionTip.value = ''
  modelActionError.value = false
  try {
    const res = await window.omni.recheckModels({ force: true })
    if (disposed || !res || !res.verification) return
    modelVerification.value = res.verification
    modelActionTip.value = res.verification.ok
      ? '已完成全量 SHA256 重算，全部通过！'
      : '检测到缺失或未通过校验的文件，请检查列表。'
    modelActionError.value = !res.verification.ok
  } finally {
    checkingModels.value = false
  }
}

async function handleResetModelDir() {
  if (checkingModels.value || !window.omni || typeof window.omni.resetModelDirectory !== 'function') return
  checkingModels.value = true
  modelActionTip.value = ''
  modelActionError.value = false
  try {
    const res = await window.omni.resetModelDirectory()
    if (!disposed && res && res.verification) {
      modelVerification.value = res.verification
      modelActionTip.value = res.verification.ok
        ? '已恢复默认模型目录并通过校验。'
        : '已恢复默认目录，请补齐缺失项。'
      modelActionError.value = !res.verification.ok
    }
  } finally {
    checkingModels.value = false
  }
}

const highlightedNotices = computed(() => openSourceNotices.value.filter((n) => n && n.highlight))
const otherNotices = computed(() => openSourceNotices.value.filter((n) => n && !n.highlight))
const verifiedAtText = computed(() => {
  if (!modelVerification.value || !modelVerification.value.checkedAt) return '—'
  return formatTime(modelVerification.value.checkedAt)
})

async function loadHistory() {
  if (!window.omni || typeof window.omni.listRecentHistory !== 'function') return
  loadingHistory.value = true
  try {
    const res = await window.omni.listRecentHistory(200)
    if (disposed || !res) return
    historyItems.value = Array.isArray(res.items) ? res.items : []
    historyTotal.value = Number(res.total) || historyItems.value.length
  } finally {
    loadingHistory.value = false
  }
}

async function handleSaveProfile() {
  if (saving.value) return
  saving.value = true
  saveError.value = ''
  saveSuccess.value = ''
  shortcutWarn.value = ''
  try {
    const res = await window.omni.updateProfile({
      name: formName.value.trim(),
      ownerTitle: formOwnerTitle.value.trim(),
      inputMode: formInputMode.value,
      hotkey: formHotkey.value.trim(),
    })
    if (!res || !res.ok) {
      saveError.value = (res && res.message) || '保存失败，请检查输入'
      return
    }
    syncProfileForm(res.profile)
    saveSuccess.value = '已保存并即时生效啦！'
    if (formInputMode.value === 'ptt' && res.shortcuts && !res.shortcuts.pttRegistered) {
      shortcutWarn.value = '该快捷键可能被其他软件占用，可换一个组合键或使用窗口内按住说话按钮。'
    }
  } catch {
    saveError.value = '保存失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

function switchTab(tab) {
  activeTab.value = tab
  clearTip.value = ''
  modelActionTip.value = ''
  if (tab === 'history') {
    void loadHistory()
  } else if (tab === 'about') {
    void loadModelVerification()
  }
}

async function handleConfirmClear() {
  if (clearing.value) return
  clearing.value = true
  clearTip.value = ''
  try {
    const res = await window.omni.clearHistory()
    confirmingClear.value = false
    if (res && res.ok) {
      historyItems.value = []
      historyTotal.value = 0
      clearTip.value = '聊天记录与当前上下文已彻底清空。'
    } else {
      clearTip.value = '清空失败，请重试。'
    }
  } finally {
    clearing.value = false
  }
}

onMounted(async () => {
  disposed = false
  await loadBootstrap()
  await loadHistory()

  if (!window.omni) return
  if (typeof window.omni.onDaughterUpdated === 'function') {
    unsubscribers.push(
      window.omni.onDaughterUpdated((updated) => {
        if (updated) syncProfileForm(updated)
      })
    )
  }
  if (typeof window.omni.onHistoryUpdated === 'function') {
    unsubscribers.push(
      window.omni.onHistoryUpdated(() => {
        if (activeTab.value === 'history') void loadHistory()
      })
    )
  }
  if (typeof window.omni.onModelVerification === 'function') {
    unsubscribers.push(
      window.omni.onModelVerification((payload) => {
        if (!payload) return
        modelVerification.value = payload
        if (Array.isArray(payload.openSourceNotices) && payload.openSourceNotices.length > 0) {
          openSourceNotices.value = payload.openSourceNotices
        }
      })
    )
  }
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
  <div class="settings-page">
    <nav class="tab-bar" role="tablist">
      <button
        type="button"
        role="tab"
        class="tab-btn"
        :class="{ active: activeTab === 'profile' }"
        :aria-selected="activeTab === 'profile'"
        @click="switchTab('profile')"
      >
        女儿档案
      </button>
      <button
        type="button"
        role="tab"
        class="tab-btn"
        :class="{ active: activeTab === 'history' }"
        :aria-selected="activeTab === 'history'"
        @click="switchTab('history')"
      >
        聊天记录（{{ historyTotal }}）
      </button>
      <button
        type="button"
        role="tab"
        class="tab-btn"
        :class="{ active: activeTab === 'about' }"
        :aria-selected="activeTab === 'about'"
        @click="switchTab('about')"
      >
        模型与关于
      </button>
    </nav>

    <main v-if="activeTab === 'profile'" class="panel">
      <div class="profile-hero">
        <img :src="PORTRAIT_URL" alt="女儿头像" class="avatar" />
        <div class="meta">
          <h1>{{ profile ? profile.name : '尚未领养' }}</h1>
          <p>领养时间：{{ adoptedDateText }}</p>
          <p>当前阶段：{{ profile ? profile.stage : '—' }} · {{ modelSummary }}</p>
          <p class="enc-tag">加密：{{ encryptionLabel }}</p>
        </div>
      </div>

      <form class="form-card" @submit.prevent="handleSaveProfile">
        <label class="field">
          <span>女儿名字（1–12 字）</span>
          <input v-model="formName" type="text" maxlength="20" @input="saveError = ''; saveSuccess = ''" />
        </label>

        <label class="field">
          <span>对你的称呼（1–10 字）</span>
          <input v-model="formOwnerTitle" type="text" maxlength="16" @input="saveError = ''; saveSuccess = ''" />
        </label>

        <label class="field">
          <span>默认语音模式</span>
          <select v-model="formInputMode" @change="saveError = ''; saveSuccess = ''; shortcutWarn = ''">
            <option value="vad">持续监听（VAD）</option>
            <option value="ptt">按住说话（PTT）</option>
            <option value="muted">仅文字 / 静音模式</option>
          </select>
        </label>

        <div class="field">
          <span>按住说话快捷键（PTT）</span>
          <div class="chip-row">
            <button
              v-for="preset in HOTKEY_PRESETS"
              :key="preset"
              type="button"
              class="preset-chip"
              :class="{ active: formHotkey === preset }"
              @click="formHotkey = preset; shortcutWarn = ''"
            >
              {{ preset }}
            </button>
          </div>
          <input
            v-model="formHotkey"
            type="text"
            maxlength="32"
            placeholder="例如：Option+Space 或 Ctrl+Space"
            @input="saveError = ''; saveSuccess = ''; shortcutWarn = ''"
          />
          <span class="hint-text">老板键（显示/隐藏桌宠）：{{ bossKeyLabel }}</span>
        </div>

        <p v-if="saveError" class="msg error">{{ saveError }}</p>
        <p v-if="shortcutWarn" class="msg warn">{{ shortcutWarn }}</p>
        <p v-if="saveSuccess" class="msg success">{{ saveSuccess }}</p>

        <button type="submit" class="btn-primary" :disabled="saving || !profile">
          {{ saving ? '保存中…' : '保存修改' }}
        </button>
      </form>
    </main>

    <main v-else-if="activeTab === 'history'" class="panel history-panel">
      <div class="history-toolbar">
        <span class="history-note">仅展示最近 200 条加密保存的对话</span>
        <div class="toolbar-actions">
          <button type="button" class="btn-secondary" :disabled="loadingHistory" @click="loadHistory">刷新</button>
          <button
            type="button"
            class="btn-danger"
            :disabled="historyTotal === 0 || clearing"
            @click="confirmingClear = true"
          >
            清空记录
          </button>
        </div>
      </div>

      <p v-if="clearTip" class="msg success">{{ clearTip }}</p>

      <div v-if="loadingHistory && historyItems.length === 0" class="empty">正在读取本地加密记录…</div>
      <div v-else-if="historyItems.length === 0" class="empty">还没有聊天记录呀，快回去和她打声招呼吧～</div>
      <ul v-else class="history-list">
        <li v-for="item in historyItems" :key="item.id" class="history-item" :class="item.role">
          <div class="item-head">
            <strong class="role-name">
              {{ item.role === 'user' ? (profile ? profile.ownerTitle : '我') : (profile ? profile.name : '小糯米') }}
            </strong>
            <div class="badges">
              <span class="badge">{{ item.source === 'text' ? '文字' : item.source === 'system' ? '系统' : '语音' }}</span>
              <span v-if="item.emotion" class="badge emotion">{{ item.emotion }}</span>
              <span v-if="item.interrupted" class="badge warn">已打断</span>
              <span v-if="item.safetyBlocked" class="badge block">已拦截</span>
            </div>
            <span class="time">{{ formatTime(item.createdAt) }}</span>
          </div>
          <p class="item-text">{{ item.content }}</p>
        </li>
      </ul>
    </main>

    <main v-else class="panel about-panel">
      <section class="form-card">
        <div class="section-head">
          <h2>本地模型完整性</h2>
          <span class="status-pill" :class="{ ok: modelVerification && modelVerification.ok, bad: modelVerification && !modelVerification.ok }">
            {{ !modelVerification ? '检测中' : modelVerification.ok ? '全部校验通过' : '存在缺失或损坏' }}
          </span>
        </div>
        <p class="about-meta">
          目录：<code>{{ modelVerification ? modelVerification.modelDir : '—' }}</code>
        </p>
        <p class="about-meta">
          档位：{{ modelSummary }} · 上次校验：{{ verifiedAtText }}
        </p>

        <ul v-if="modelVerification && Array.isArray(modelVerification.items)" class="model-mini-list">
          <li v-for="item in modelVerification.items" :key="item.key + ':' + item.relativePath" class="model-mini-item">
            <span class="mini-name">{{ item.displayName }}</span>
            <span class="mini-size">{{ item.expectedSizeLabel }}</span>
            <span class="badge" :class="{ emotion: item.status === 'ok', block: item.status === 'corrupted', warn: item.status === 'missing' }">
              {{
                !item.required && item.status !== 'ok'
                  ? '外部 API'
                  : item.status === 'ok'
                    ? (item.fromCache ? '通过(缓存)' : '通过(实算)')
                    : item.status === 'corrupted'
                      ? '损坏'
                      : '缺失'
              }}
            </span>
          </li>
        </ul>

        <p v-if="modelActionTip" class="msg" :class="modelActionError ? 'error' : 'success'">{{ modelActionTip }}</p>

        <div class="toolbar-actions wrap">
          <button type="button" class="btn-secondary" :disabled="checkingModels" @click="handleSelectModelDir">
            选择模型文件夹
          </button>
          <button type="button" class="btn-primary" :disabled="checkingModels" @click="handleForceRecheckModels">
            {{ checkingModels ? '校验中…' : '强制重新校验' }}
          </button>
          <button
            v-if="modelVerification && modelVerification.customModelDir"
            type="button"
            class="btn-secondary"
            :disabled="checkingModels"
            @click="handleResetModelDir"
          >
            恢复默认目录
          </button>
        </div>
      </section>

      <section class="form-card">
        <h2 class="section-title">开源许可证与模型署名</h2>

        <div v-for="notice in highlightedNotices" :key="notice.name" class="attribution-card">
          <strong>{{ notice.attribution }}</strong>
          <p class="attr-license">许可证：{{ notice.license }}</p>
          <p class="attr-note">{{ notice.note }}</p>
          <p class="attr-url">协议地址：<code>{{ notice.licenseUrl }}</code></p>
        </div>

        <ul class="notice-list">
          <li v-for="notice in otherNotices" :key="notice.name" class="notice-item">
            <div class="notice-top">
              <strong>{{ notice.name }}</strong>
              <span class="badge">{{ notice.license }}</span>
            </div>
            <p class="notice-sub">{{ notice.attribution }} · {{ notice.note }}</p>
            <p class="notice-url"><code>{{ notice.licenseUrl }}</code></p>
          </li>
        </ul>
      </section>
    </main>

    <div v-if="confirmingClear" class="modal-mask" @click.self="confirmingClear = false">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="确认清空聊天记录">
        <h3>确定要清空全部聊天记录吗？</h3>
        <p>清空后会抹除本地数据库中的全部对话，并重置她当前的短期记忆上下文，无法撤销。</p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmingClear = false">取消</button>
          <button type="button" class="btn-danger solid" :disabled="clearing" @click="handleConfirmClear">
            {{ clearing ? '清空中…' : '确认清空' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-page {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px;
  gap: 12px;
  background: #fff8f3;
  color: #5e4447;
  overflow: hidden;
}

.tab-bar {
  display: flex;
  gap: 8px;
  padding: 4px;
  border-radius: 14px;
  background: rgba(255, 183, 197, 0.22);
  flex-shrink: 0;
}

.tab-btn {
  flex: 1;
  padding: 8px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: rgba(94, 68, 71, 0.72);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.tab-btn.active {
  background: #fff;
  color: #b44f67;
  box-shadow: 0 2px 8px rgba(94, 68, 71, 0.08);
}

.panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  overflow-y: auto;
}

.profile-hero {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px;
  border-radius: 18px;
  background: #fff;
  border: 1px solid rgba(255, 183, 197, 0.55);
}

.avatar {
  width: 72px;
  height: 72px;
  border-radius: 999px;
  object-fit: contain;
  background: #ffeef2;
  border: 1.5px solid rgba(255, 183, 197, 0.75);
  flex-shrink: 0;
}

.meta h1 {
  margin: 0 0 4px;
  font-size: 18px;
}

.meta p {
  margin: 2px 0;
  font-size: 12px;
  color: rgba(94, 68, 71, 0.74);
}

.enc-tag {
  color: #3f8a5f !important;
  font-weight: 600;
}

.form-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border-radius: 18px;
  background: #fff;
  border: 1px solid rgba(255, 183, 197, 0.55);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
}

.field input,
.field select {
  width: 100%;
  padding: 9px 12px;
  border-radius: 12px;
  border: 1.5px solid rgba(255, 183, 197, 0.7);
  background: #fffcfa;
  color: #5e4447;
  font: inherit;
  font-size: 13px;
  outline: none;
}

.field input:focus,
.field select:focus {
  border-color: #f07d9b;
}

.msg {
  margin: 0;
  font-size: 12px;
}

.msg.error {
  color: #cc445c;
}

.msg.success {
  color: #3f8a5f;
}

.msg.warn {
  color: #9f6416;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 183, 197, 0.72);
  background: #fffcfa;
  color: #7c565c;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.preset-chip.active {
  background: #ff99b3;
  border-color: #ff99b3;
  color: #fff;
}

.hint-text {
  font-size: 11px;
  font-weight: 400;
  color: rgba(94, 68, 71, 0.58);
}

.about-panel {
  gap: 12px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-head h2,
.section-title {
  margin: 0;
  font-size: 14px;
  color: #5e4447;
}

.status-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(94, 68, 71, 0.08);
  color: rgba(94, 68, 71, 0.72);
}

.status-pill.ok {
  background: rgba(63, 138, 95, 0.14);
  color: #2f704a;
}

.status-pill.bad {
  background: rgba(217, 76, 103, 0.14);
  color: #b4344e;
}

.about-meta {
  margin: 0;
  font-size: 11.5px;
  color: rgba(94, 68, 71, 0.72);
  word-break: break-all;
}

.about-meta code,
.attr-url code,
.notice-url code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  background: rgba(94, 68, 71, 0.06);
  padding: 1px 4px;
  border-radius: 5px;
}

.model-mini-list,
.notice-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.model-mini-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  padding: 6px 8px;
  border-radius: 10px;
  background: #fffcfa;
  border: 1px solid rgba(255, 183, 197, 0.35);
}

.mini-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-size {
  font-size: 11px;
  color: rgba(94, 68, 71, 0.62);
}

.toolbar-actions.wrap {
  flex-wrap: wrap;
}

.attribution-card {
  padding: 11px 12px;
  border-radius: 12px;
  background: #fff3f6;
  border: 1.5px solid rgba(242, 121, 153, 0.55);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.attribution-card strong {
  font-size: 12.5px;
  color: #9e3d56;
}

.attr-license,
.attr-note,
.attr-url,
.notice-sub,
.notice-url {
  margin: 0;
  font-size: 11px;
  color: rgba(94, 68, 71, 0.74);
  word-break: break-all;
}

.notice-item {
  padding: 7px 9px;
  border-radius: 10px;
  background: #fffcfa;
  border: 1px solid rgba(255, 183, 197, 0.35);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.notice-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
}

.history-panel {
  overflow: hidden;
}

.history-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
}

.history-note {
  font-size: 12px;
  color: rgba(94, 68, 71, 0.65);
}

.toolbar-actions {
  display: flex;
  gap: 8px;
}

.history-list {
  list-style: none;
  margin: 0;
  padding: 0 2px 0 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  overflow-y: auto;
}

.history-item {
  padding: 10px 12px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid rgba(255, 183, 197, 0.45);
}

.history-item.user {
  background: #fffaf5;
  border-color: rgba(232, 196, 170, 0.65);
}

.history-item.assistant {
  background: #fff4f7;
  border-color: rgba(255, 183, 197, 0.65);
}

.item-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  flex-wrap: wrap;
}

.role-name {
  font-size: 12px;
  color: #5e4447;
}

.badges {
  display: flex;
  gap: 4px;
}

.badge {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  background: rgba(94, 68, 71, 0.08);
  color: rgba(94, 68, 71, 0.72);
}

.badge.emotion {
  background: rgba(255, 153, 179, 0.25);
  color: #b44f67;
}

.badge.warn {
  background: rgba(242, 176, 86, 0.25);
  color: #9f6416;
}

.badge.block {
  background: rgba(217, 76, 103, 0.16);
  color: #b9334d;
}

.time {
  margin-left: auto;
  font-size: 10.5px;
  color: rgba(94, 68, 71, 0.48);
}

.item-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.empty {
  flex: 1;
  display: grid;
  place-items: center;
  font-size: 13px;
  color: rgba(94, 68, 71, 0.56);
  background: #fff;
  border-radius: 16px;
  border: 1px dashed rgba(255, 183, 197, 0.65);
}

.btn-primary,
.btn-secondary,
.btn-danger {
  padding: 8px 14px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.btn-primary {
  border: 0;
  background: linear-gradient(135deg, #ff99b3, #f27999);
  color: #fff;
}

.btn-secondary {
  border: 1px solid rgba(255, 183, 197, 0.8);
  background: #fff;
  color: #7c565c;
}

.btn-danger {
  border: 1px solid rgba(217, 76, 103, 0.5);
  background: #fff0f3;
  color: #c23b55;
}

.btn-danger.solid {
  border: 0;
  background: #d94c67;
  color: #fff;
}

.btn-primary:disabled,
.btn-secondary:disabled,
.btn-danger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.modal-mask {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(62, 42, 46, 0.28);
  backdrop-filter: blur(4px);
}

.modal-card {
  width: min(340px, 100%);
  padding: 18px;
  border-radius: 18px;
  background: #fffaf6;
  border: 1px solid rgba(255, 183, 197, 0.75);
  box-shadow: 0 18px 36px rgba(94, 68, 71, 0.2);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.modal-card h3 {
  margin: 0;
  font-size: 15px;
}

.modal-card p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: rgba(94, 68, 71, 0.74);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
</style>
