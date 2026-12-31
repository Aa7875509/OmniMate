<script setup>
import { onMounted, reactive, ref } from 'vue'

const form = reactive({ provider: 'local', baseUrl: '', model: '', apiKey: '' })
const hasKey = ref(false)
const busy = ref('')
const notice = ref({ type: '', text: '' })

/**
 * 用主进程返回的公开设置刷新表单，Key 输入框始终清空。
 * @param {{ provider: string, baseUrl: string, model: string, hasKey: boolean }} settings
 */
function applySettings(settings) {
  form.provider = settings.provider
  form.baseUrl = settings.baseUrl
  form.model = settings.model
  form.apiKey = ''
  hasKey.value = settings.hasKey
}

/**
 * 执行一次设置操作，统一处理忙碌状态与提示。
 * @param {string} name
 * @param {() => Promise<any>} action
 * @param {(res: any) => string} successText
 */
async function run(name, action, successText) {
  if (busy.value) return
  busy.value = name
  notice.value = { type: '', text: '' }
  try {
    const res = await action()
    if (!res.ok) {
      notice.value = { type: 'error', text: res.message }
      return
    }
    if (res.settings) applySettings(res.settings)
    notice.value = { type: 'success', text: successText(res) }
  } catch {
    notice.value = { type: 'error', text: '操作没有成功，请再试一次' }
  } finally {
    busy.value = ''
  }
}

function save() {
  return run('save', () => window.omni.saveLlmSettings({ ...form }), () => '已保存，小糯米正在换上新的大脑')
}

function testConnection() {
  return run('test', () => window.omni.testLlmConnection({ ...form }), (res) => `连接成功，用时 ${(res.latencyMs / 1000).toFixed(1)} 秒`)
}

function clearKey() {
  return run('clear', () => window.omni.clearLlmKey(), () => 'Key 已删除，已切回本地模型')
}

onMounted(() => {
  void run('load', () => window.omni.getLlmSettings(), () => '')
})
</script>

<template>
  <form class="settings" @submit.prevent="save">
    <h1>大模型底座</h1>

    <div class="providers" role="radiogroup" aria-label="大模型来源">
      <label :class="{ active: form.provider === 'local' }">
        <input v-model="form.provider" type="radio" value="local" />
        本地模型
      </label>
      <label :class="{ active: form.provider === 'api' }">
        <input v-model="form.provider" type="radio" value="api" />
        我的 API
      </label>
    </div>

    <p v-if="form.provider === 'local'" class="hint">聊天内容只在这台电脑上处理，可以断网使用。</p>

    <template v-else>
      <label class="field">
        API 地址
        <input v-model="form.baseUrl" type="text" placeholder="https://api.example.com/v1" spellcheck="false" />
      </label>
      <label class="field">
        API Key
        <input
          v-model="form.apiKey"
          type="password"
          autocomplete="off"
          :placeholder="hasKey ? '已保存，留空则不修改' : '粘贴你的 Key'"
        />
      </label>
      <label class="field">
        大模型名称
        <input v-model="form.model" type="text" placeholder="服务商提供的模型 ID" spellcheck="false" />
      </label>
      <p class="hint">
        支持 OpenAI 兼容接口。启用后，你说的话（转成的文字）和最近 10 轮聊天（包括之前用本地模型聊的）会发给这个地址，意图识别和会话摘要也会调用该接口并可能产生少量额外请求与费用；录音不会上传。
      </p>
      <button v-if="hasKey" type="button" class="link" :disabled="Boolean(busy)" @click="clearKey">删除已保存的 Key</button>
    </template>

    <p class="notice" :class="notice.type" role="status">{{ notice.text }}</p>

    <div class="actions">
      <button v-if="form.provider === 'api'" type="button" :disabled="Boolean(busy)" @click="testConnection">
        {{ busy === 'test' ? '测试中…' : '测试连接' }}
      </button>
      <button type="submit" class="primary" :disabled="Boolean(busy)">
        {{ busy === 'save' ? '保存中…' : '保存' }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.settings {
  height: 100%;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  background: #fff8f3;
  color: #4a3a3f;
  font-size: 14px;
}

h1 {
  margin: 0;
  font-size: 18px;
}

p {
  margin: 0;
}

.providers {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.providers label {
  padding: 10px 12px;
  border: 1px solid #ead9d1;
  border-radius: 10px;
  background: #fff;
  cursor: pointer;
}

.providers label.active {
  border-color: #d94c67;
}

.providers input {
  accent-color: #d94c67;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-weight: 600;
}

.field input {
  padding: 9px 12px;
  border: 1px solid #ead9d1;
  border-radius: 10px;
  background: #fff;
  font-weight: 400;
}

.field input:focus-visible {
  outline: 2px solid #d94c67;
  outline-offset: -1px;
}

.hint {
  color: #806c72;
  font-size: 12px;
  line-height: 1.6;
}

.link {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  color: #b93650;
  font-size: 12px;
  cursor: pointer;
}

.notice {
  min-height: 20px;
  margin-top: auto;
  line-height: 1.5;
}

.notice.error {
  color: #b93650;
}

.notice.success {
  color: #2f7a4d;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.actions button {
  padding: 9px 18px;
  border: 1px solid #ead9d1;
  border-radius: 999px;
  background: #fff;
  cursor: pointer;
}

.actions .primary {
  border-color: #d94c67;
  background: #d94c67;
  color: #fff;
}

button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
