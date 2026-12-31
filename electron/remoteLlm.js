const IDLE_TIMEOUT_MS = 30000
const TOTAL_TIMEOUT_MS = 90000
const MAX_REPLY_CHARS = 4000
const MAX_DETAIL_CHARS = 120

/** 可直接展示给主人的接口错误，message 不含 Key。 */
class LlmApiError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message)
    this.name = 'LlmApiError'
    this.code = code
  }
}

/**
 * 去掉思考内容，避免被朗读或误当作正文解析。
 * @param {string} text
 * @returns {string}
 */
function stripThinking(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trimStart()
}

/**
 * 从可能带 Markdown 围栏的回复中取出 JSON 主体，取不到时原样返回。
 * @param {string} text
 * @returns {string}
 */
function extractJsonBody(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  return start !== -1 && end > start ? text.slice(start, end + 1) : text
}

/**
 * 将 HTTP 状态码转成人话错误。
 * @param {number} status
 * @param {string} [detail]
 * @returns {LlmApiError}
 */
function toHttpError(status, detail = '') {
  const suffix = detail ? `：${detail}` : ''
  if (status === 401 || status === 403) return new LlmApiError('auth', 'API Key 不对，或没有权限用这个模型')
  if (status === 402) return new LlmApiError('balance', 'API 账户余额不足')
  if (status === 404) return new LlmApiError('not-found', '找不到接口或模型，请检查地址（通常以 /v1 结尾）和模型名称')
  if (status === 429) return new LlmApiError('rate-limit', '请求太频繁或额度用完了，稍后再试')
  if (status >= 500) return new LlmApiError('server', `大模型服务出错了（${status}），稍后再试`)
  return new LlmApiError('request', `大模型服务拒绝了请求（${status}）${suffix}`)
}

/**
 * 提取服务端错误说明，并抹掉可能回显的 Key。
 * @param {string} body
 * @param {string} apiKey
 * @returns {string}
 */
function readErrorDetail(body, apiKey) {
  let detail = ''
  try {
    const parsed = JSON.parse(body)
    detail = (parsed.error && parsed.error.message) || parsed.message || ''
  } catch {
    return ''
  }
  const text = String(detail)
  return (apiKey ? text.split(apiKey).join('***') : text).slice(0, MAX_DETAIL_CHARS)
}

/**
 * 调用 OpenAI 兼容的 /chat/completions 流式接口。
 * 只发送各家通用的必需参数，避免部分模型拒绝 temperature、max_tokens 等字段。
 * @param {object} options
 * @param {{ baseUrl: string, model: string, apiKey: string }} options.config
 * @param {Array<{ role: string, content: string }>} options.messages
 * @param {typeof fetch} options.fetchImpl
 * @param {AbortSignal} [options.signal]
 * @param {(visibleText: string) => void} [options.onText] 参数为截至目前的完整可见文本
 * @param {number} [options.idleTimeoutMs]
 * @returns {Promise<string>}
 */
async function streamChat({ config, messages, fetchImpl, signal, onText, idleTimeoutMs = IDLE_TIMEOUT_MS }) {
  const ctrl = new AbortController()
  let timedOut = false
  const onTimeout = () => {
    timedOut = true
    ctrl.abort()
  }
  const onAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) ctrl.abort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  const totalTimer = setTimeout(onTimeout, TOTAL_TIMEOUT_MS)
  let idleTimer = setTimeout(onTimeout, idleTimeoutMs)
  const touch = () => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(onTimeout, idleTimeoutMs)
  }

  let raw = ''
  const consume = (payload) => {
    if (payload.error) {
      const detail = readErrorDetail(JSON.stringify(payload), config.apiKey)
      throw new LlmApiError('server', `大模型服务出错了${detail ? `：${detail}` : ''}`)
    }
    const choice = payload.choices && payload.choices[0]
    const part = choice && (choice.delta || choice.message)
    if (!part || typeof part.content !== 'string' || !part.content) return
    raw += part.content
    if (onText) onText(stripThinking(raw))
  }

  try {
    const headers = { 'Content-Type': 'application/json' }
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`
    const res = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: config.model, messages, stream: true }),
      // 不跟随跳转，防止 Key 与对话被带到其他地址
      redirect: 'error',
      signal: ctrl.signal,
    })
    touch()
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw toHttpError(res.status, readErrorDetail(body, config.apiKey))
    }

    const type = res.headers.get('content-type') || ''
    if (type.includes('application/json')) {
      consume(await res.json())
    } else if (type.includes('text/html') || !res.body) {
      throw new LlmApiError('not-found', '这个地址不是大模型接口，请检查地址（通常以 /v1 结尾）')
    } else {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const consumeLine = (line) => {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) return
        const data = trimmed.slice(5).trim()
        if (!data || data === '[DONE]') return
        let payload
        try {
          payload = JSON.parse(data)
        } catch {
          return
        }
        consume(payload)
      }
      while (stripThinking(raw).length < MAX_REPLY_CHARS) {
        const { done, value } = await reader.read()
        if (done) break
        touch()
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop()
        for (const line of lines) consumeLine(line)
      }
      consumeLine(buffer + decoder.decode())
    }

    const text = stripThinking(raw).trim()
    if (!text) throw new LlmApiError('empty', '大模型没有返回内容，请检查模型名称')
    return text
  } catch (err) {
    if (timedOut) throw new LlmApiError('timeout', '大模型太久没回应，请检查网络或稍后再试')
    if (err instanceof LlmApiError || (signal && signal.aborted)) throw err
    throw new LlmApiError('network', '连不上大模型服务，请检查网络和 API 地址')
  } finally {
    clearTimeout(totalTimer)
    clearTimeout(idleTimer)
    if (signal) signal.removeEventListener('abort', onAbort)
    // 正常读完时无副作用；提前退出时用于关闭连接
    ctrl.abort()
  }
}

/**
 * 创建与 LlamaChatSession 用法一致的远程会话，使历史裁剪、人设更新、清空等逻辑可直接复用。
 * @param {object} options
 * @param {{ baseUrl: string, model: string, apiKey: string }} options.config
 * @param {typeof fetch} options.fetchImpl
 * @param {string} options.systemPrompt
 * @param {string} options.formatPrompt 外部接口没有本地 grammar 约束，需写明输出格式
 */
function createRemoteSession({ config, fetchImpl, systemPrompt, formatPrompt }) {
  let history = [{ type: 'system', text: systemPrompt }]

  const toMessage = (item) => {
    if (item.type === 'system') {
      return { role: 'system', content: `${item.text.replace('/no_think', '')}\n${formatPrompt}` }
    }
    if (item.type === 'user') return { role: 'user', content: item.text }
    return { role: 'assistant', content: item.response.join('') }
  }

  return {
    getChatHistory: () => [...history],
    setChatHistory: (items) => {
      history = [...items]
    },
    dispose: () => {},
    /**
     * @param {string} userText
     * @param {{ signal?: AbortSignal, onTextChunk?: (chunk: string) => void }} [options]
     */
    async prompt(userText, { signal, onTextChunk } = {}) {
      const userItem = { type: 'user', text: userText }
      let emitted = 0
      const text = await streamChat({
        config,
        fetchImpl,
        signal,
        messages: [...history, userItem].map(toMessage),
        onText: (visible) => {
          // 只流出 JSON 部分，跳过围栏与未闭合的思考标签
          const start = visible.indexOf('{')
          if (start === -1 || !onTextChunk) return
          const body = visible.slice(start)
          if (body.length > emitted) onTextChunk(body.slice(emitted))
          emitted = body.length
        },
      })
      const reply = extractJsonBody(text)
      history.push(userItem, { type: 'model', response: [reply] })
      return reply
    },
  }
}

/**
 * 执行一次轻量非流式单次补全（供 D22 自定义 API 模式下的意图路由与会话摘要使用）。
 * 不污染主对话历史，带短超时与 AbortSignal 支持。
 * @param {object} options
 * @param {{ baseUrl: string, model: string, apiKey: string }} options.config
 * @param {Array<{ role: string, content: string }>} options.messages
 * @param {typeof fetch} options.fetchImpl
 * @param {AbortSignal} [options.signal]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<string>}
 */
async function completePrompt({ config, messages, fetchImpl, signal, timeoutMs = 10000 }) {
  return streamChat({
    config,
    messages,
    fetchImpl,
    signal,
    idleTimeoutMs: timeoutMs,
  })
}

module.exports = { LlmApiError, completePrompt, createRemoteSession, extractJsonBody, streamChat }
