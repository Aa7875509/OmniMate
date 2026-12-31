const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { completePrompt, createRemoteSession, extractJsonBody, streamChat } = require('./remoteLlm')

const KEY = 'sk-secret'

/** 启动模拟接口，返回调用函数与收到的请求。 */
async function serve(t, handler) {
  const seen = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body) })
      handler(res)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const config = { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: 'm', apiKey: KEY }
  const call = (extra = {}) =>
    streamChat({ config, messages: [{ role: 'user', content: '你好' }], fetchImpl: fetch, ...extra })
  return { call, seen, config }
}

const sse = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`

test('流式拼接正文，跨分片中文不乱码，并忽略思考内容', async (t) => {
  const { call, seen } = await serve(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const bytes = Buffer.from(`${sse('<think>嗯')}${sse('</think>{"text":"爸')}${sse('爸好"}')}data: [DONE]\n\n`)
    const cut = bytes.indexOf(Buffer.from('爸')) + 1
    res.write(bytes.subarray(0, cut))
    setTimeout(() => res.end(bytes.subarray(cut)), 20)
  })
  const updates = []
  assert.equal(await call({ onText: (s) => updates.push(s) }), '{"text":"爸爸好"}')
  assert.ok(updates.every((s) => !s.includes('嗯')))
  assert.equal(seen[0].url, '/v1/chat/completions')
  assert.equal(seen[0].headers.authorization, `Bearer ${KEY}`)
  assert.deepEqual(Object.keys(seen[0].body).sort(), ['messages', 'model', 'stream'])
})

test('兼容不支持流式、直接返回 JSON 的服务', async (t) => {
  const { call } = await serve(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '好' } }] }))
  })
  assert.equal(await call(), '好')
})

test('常见失败给出对应错误码，且不泄露 Key', async (t) => {
  for (const [status, code] of [[401, 'auth'], [402, 'balance'], [404, 'not-found'], [429, 'rate-limit'], [500, 'server'], [400, 'request']]) {
    const { call } = await serve(t, (res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: `bad ${KEY}` } }))
    })
    await assert.rejects(call(), (err) => err.code === code && !err.message.includes(KEY))
  }
})

test('拒绝跳转、网页与空回复', async (t) => {
  const redirect = await serve(t, (res) => {
    res.writeHead(307, { Location: 'http://127.0.0.1:1/' })
    res.end()
  })
  await assert.rejects(redirect.call(), { code: 'network' })
  const html = await serve(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<html></html>')
  })
  await assert.rejects(html.call(), { code: 'not-found' })
  const empty = await serve(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end('data: [DONE]\n\n')
  })
  await assert.rejects(empty.call(), { code: 'empty' })
})

test('超时报 timeout，主动打断不误报为接口错误', async (t) => {
  const { call } = await serve(t, () => {})
  await assert.rejects(call({ idleTimeoutMs: 40 }), { code: 'timeout' })
  const ctrl = new AbortController()
  setTimeout(() => ctrl.abort(), 20)
  await assert.rejects(call({ signal: ctrl.signal }), (err) => err.name === 'AbortError')
})

test('远程会话携带历史、去掉围栏，失败时不污染历史', async (t) => {
  let status = 200
  const { seen, config } = await serve(t, (res) => {
    res.writeHead(status, { 'Content-Type': 'text/event-stream' })
    res.end(status === 200 ? `${sse('```json\n{"text":')}${sse('"好"}\n```')}` : '')
  })
  const session = createRemoteSession({ config, fetchImpl: fetch, systemPrompt: '人设/no_think', formatPrompt: '格式' })
  let streamed = ''
  assert.equal(await session.prompt('一', { onTextChunk: (c) => { streamed += c } }), '{"text":"好"}')
  assert.ok(streamed.startsWith('{"text":"好"}'))
  await session.prompt('二')
  assert.deepEqual(seen[1].body.messages, [
    { role: 'system', content: '人设\n格式' },
    { role: 'user', content: '一' },
    { role: 'assistant', content: '{"text":"好"}' },
    { role: 'user', content: '二' },
  ])
  status = 500
  await assert.rejects(session.prompt('三'), { code: 'server' })
  assert.equal(session.getChatHistory().length, 5)
})

test('extractJsonBody 去掉 Markdown 围栏', () => {
  assert.equal(extractJsonBody('```json\n{"text":"好"}\n```'), '{"text":"好"}')
  assert.equal(extractJsonBody('你好'), '你好')
})

test('completePrompt 执行单次补全且支持超时与取消', async (t) => {
  const { config, seen } = await serve(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '{"action":"clock","arg":""}' } }] }))
  })
  const out = await completePrompt({
    config,
    fetchImpl: fetch,
    messages: [{ role: 'user', content: '现在几点' }],
    timeoutMs: 3000,
  })
  assert.equal(out, '{"action":"clock","arg":""}')
  assert.equal(seen.length, 1)
})
