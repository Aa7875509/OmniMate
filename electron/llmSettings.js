const fs = require('fs')
const path = require('path')

const DEFAULT_SETTINGS = Object.freeze({ provider: 'local', baseUrl: '', model: '', keyEnc: '' })
const MAX_URL_CHARS = 500
const MAX_MODEL_CHARS = 200
const MAX_KEY_CHARS = 1000

/**
 * 判断主机是否为本机或局域网地址（仅这类地址允许 http 与免 Key）。
 * @param {string} hostname
 * @returns {boolean}
 */
function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

/**
 * 校验并规范化 OpenAI 兼容接口地址，返回不含末尾斜杠与 /chat/completions 的基址。
 * @param {unknown} value
 * @returns {{ ok: true, baseUrl: string, origin: string, isPrivate: boolean } | { ok: false, message: string }}
 */
function normalizeBaseUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return { ok: false, message: '请填写 API 地址' }
  if (raw.length > MAX_URL_CHARS) return { ok: false, message: 'API 地址太长了' }
  let url
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, message: 'API 地址格式不对，应以 https:// 开头' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, message: 'API 地址应以 https:// 开头' }
  }
  if (url.username || url.password || url.search || url.hash) {
    return { ok: false, message: 'API 地址里不要带账号、密码或参数' }
  }
  const isPrivate = isPrivateHost(url.hostname)
  if (url.protocol === 'http:' && !isPrivate) {
    return { ok: false, message: '外网地址必须使用 https://，否则 Key 会明文传输' }
  }
  const pathname = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  return { ok: true, baseUrl: `${url.origin}${pathname}`, origin: url.origin, isPrivate }
}

/**
 * 创建大模型设置存储。Key 经 safeStorage 加密后落盘，且不会出现在公开设置中。
 * @param {object} options
 * @param {string} options.filePath
 * @param {{ isEncryptionAvailable: () => boolean, encryptString: (s: string) => Buffer, decryptString: (b: Buffer) => string }} options.safeStorage
 */
function createLlmSettingsStore({ filePath, safeStorage }) {
  function read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      const pick = (key) => (typeof parsed[key] === 'string' ? parsed[key] : '')
      return {
        provider: parsed.provider === 'api' ? 'api' : 'local',
        baseUrl: pick('baseUrl'),
        model: pick('model'),
        keyEnc: pick('keyEnc'),
      }
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }

  function write(settings) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, filePath)
  }

  function decryptKey(keyEnc) {
    if (!keyEnc) return ''
    try {
      return safeStorage.decryptString(Buffer.from(keyEnc, 'base64'))
    } catch {
      return ''
    }
  }

  /** 供界面展示的设置，只告知是否已存 Key。 */
  function getPublic() {
    const { provider, baseUrl, model, keyEnc } = read()
    return { provider, baseUrl, model, hasKey: Boolean(keyEnc) }
  }

  /** 供子进程使用的运行时配置，含明文 Key，禁止发往渲染进程或写日志。 */
  function getRuntime() {
    const saved = read()
    if (saved.provider !== 'api') return { provider: 'local' }
    return {
      provider: 'api',
      baseUrl: saved.baseUrl,
      model: saved.model,
      apiKey: decryptKey(saved.keyEnc),
    }
  }

  /**
   * 校验表单并合并已存 Key。更换服务地址时不沿用旧 Key，避免把它发给另一家服务。
   * @param {any} input
   */
  function resolveApiConfig(input) {
    const form = input && typeof input === 'object' ? input : {}
    const url = normalizeBaseUrl(form.baseUrl)
    if (!url.ok) return url
    const model = typeof form.model === 'string' ? form.model.trim() : ''
    if (!model) return { ok: false, message: '请填写大模型名称' }
    if (model.length > MAX_MODEL_CHARS) return { ok: false, message: '大模型名称太长了' }

    let apiKey = typeof form.apiKey === 'string' ? form.apiKey.trim() : ''
    if (apiKey.length > MAX_KEY_CHARS || /[^\x21-\x7e]/.test(apiKey)) {
      return { ok: false, message: 'API Key 里有空格或特殊字符，请重新复制' }
    }
    if (!apiKey) {
      const saved = read()
      const savedUrl = normalizeBaseUrl(saved.baseUrl)
      if (saved.keyEnc && savedUrl.ok && savedUrl.origin === url.origin) {
        apiKey = decryptKey(saved.keyEnc)
      }
    }
    if (!apiKey && !url.isPrivate) {
      return { ok: false, message: '请填写 API Key（更换地址后需要重新填写）' }
    }
    return { ok: true, config: { provider: 'api', baseUrl: url.baseUrl, model, apiKey } }
  }

  /**
   * 保存设置。切回本地模型时保留 API 配置，方便以后再切换。
   * @param {any} input
   * @returns {{ ok: boolean, message?: string }}
   */
  function save(input) {
    if (!input || input.provider !== 'api') {
      write({ ...read(), provider: 'local' })
      return { ok: true }
    }
    const resolved = resolveApiConfig(input)
    if (!resolved.ok) return resolved
    const { baseUrl, model, apiKey } = resolved.config
    if (apiKey && !safeStorage.isEncryptionAvailable()) {
      return { ok: false, message: '系统钥匙串不可用，无法安全保存 Key' }
    }
    const keyEnc = apiKey ? safeStorage.encryptString(apiKey).toString('base64') : ''
    write({ provider: 'api', baseUrl, model, keyEnc })
    return { ok: true }
  }

  /** 删除已存 Key，并切回本地模型。 */
  function clearKey() {
    write({ ...read(), provider: 'local', keyEnc: '' })
    return { ok: true }
  }

  return { getPublic, getRuntime, resolveApiConfig, save, clearKey }
}

module.exports = { createLlmSettingsStore, isPrivateHost, normalizeBaseUrl }
