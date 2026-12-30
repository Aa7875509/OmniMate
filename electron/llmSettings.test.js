const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createLlmSettingsStore, normalizeBaseUrl } = require('./llmSettings')

const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from([...s].reverse().join('')),
  decryptString: (b) => [...b.toString()].reverse().join(''),
}

function setup(t, safeStorage = fakeSafeStorage) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-llm-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const filePath = path.join(dir, 'OmniMate', 'llm-settings.json')
  return { filePath, store: createLlmSettingsStore({ filePath, safeStorage }) }
}

const FORM = { provider: 'api', baseUrl: 'https://api.example.com/v1/', model: ' my-model ', apiKey: 'sk-secret' }

test('normalizeBaseUrl 规范化地址并拒绝不安全写法', () => {
  assert.equal(normalizeBaseUrl('https://a.com/v1/chat/completions').baseUrl, 'https://a.com/v1')
  assert.equal(normalizeBaseUrl('https://a.com/').baseUrl, 'https://a.com')
  assert.equal(normalizeBaseUrl('http://127.0.0.1:11434/v1').ok, true)
  assert.equal(normalizeBaseUrl('http://192.168.1.5:8000/v1').ok, true)
  for (const bad of ['', 'abc', 'http://a.com/v1', 'http://10.evil.com/v1', 'file:///etc', 'https://u:p@a.com', 'https://a.com?k=1', null]) {
    assert.equal(normalizeBaseUrl(bad).ok, false, String(bad))
  }
})

test('默认使用本地模型，保存后 Key 加密落盘且不进公开设置', (t) => {
  const { filePath, store } = setup(t)
  assert.deepEqual(store.getRuntime(), { provider: 'local' })
  assert.equal(store.save(FORM).ok, true)
  assert.ok(!fs.readFileSync(filePath, 'utf8').includes('sk-secret'))
  assert.deepEqual(store.getPublic(), {
    provider: 'api', baseUrl: 'https://api.example.com/v1', model: 'my-model', hasKey: true,
  })
  assert.equal(store.getRuntime().apiKey, 'sk-secret')
})

test('同一服务可沿用旧 Key，换服务必须重填', (t) => {
  const { store } = setup(t)
  store.save(FORM)
  assert.equal(store.save({ ...FORM, model: 'other', apiKey: '' }).ok, true)
  assert.equal(store.getRuntime().apiKey, 'sk-secret')
  assert.equal(store.resolveApiConfig({ ...FORM, baseUrl: 'https://other.com/v1', apiKey: '' }).ok, false)
  const lan = store.resolveApiConfig({ ...FORM, baseUrl: 'http://localhost:11434/v1', apiKey: '' })
  assert.equal(lan.config.apiKey, '')
})

test('切回本地保留配置，删除 Key 后切回本地', (t) => {
  const { store } = setup(t)
  store.save(FORM)
  store.save({ provider: 'local' })
  assert.deepEqual(store.getRuntime(), { provider: 'local' })
  assert.equal(store.getPublic().hasKey, true)
  store.clearKey()
  assert.equal(store.getPublic().hasKey, false)
})

test('钥匙串不可用时拒绝保存 Key', (t) => {
  const { filePath, store } = setup(t, { ...fakeSafeStorage, isEncryptionAvailable: () => false })
  assert.equal(store.save(FORM).ok, false)
  assert.equal(fs.existsSync(filePath), false)
})
