import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { fileURLToPath } from 'url'
import { getLlama, LlamaChatSession } from 'node-llama-cpp'

const require = createRequire(import.meta.url)
const sherpa = require('sherpa-onnx-node')
const {
  ROUTER_OUTPUT_SCHEMA,
  buildRouterPrompt,
  classifyByRules,
  validateRouterDecision,
} = require('../../../electron/brain/intent.js')
const { checkSentenceHonesty } = require('../../../electron/brain/honestyGuard.js')
const { extractIncrementalJsonField, splitSpeakableSentences } = require('../../../electron/dialogueGuard.js')
const { runCalcTool, runClockTool, runUnavailableTool, buildClarifyReply, buildRecallUnknownReply } = require('../../../electron/brain/tools.js')
const { buildSystemPrompt } = require('../../../electron/persona.js')
const { resolveModelPaths } = require('../../../electron/modelConfig.js')
const { buildSpeechRequest, buildTtsConfig, writeExtraLexicon } = require('../../../electron/voiceProfile.js')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../../..')
const DATASET_PATH = path.join(__dirname, 'dataset.json')
const OUT_PATH = path.join(ROOT, 'models/gate-test/g9-result.json')

const TURN_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    emotion: { enum: ['neutral', 'happy', 'shy', 'relaxed', 'thinking', 'sad', 'pout', 'surprised', 'sleepy', 'proud'] },
    text: { type: 'string' },
    intensity: { type: 'number' },
    motion: { enum: ['none', 'idle_look_curious', 'greet_wave', 'nod_agree', 'happy_hop', 'think_tilt', 'shy_fidget', 'pout_down', 'sleepy_yawn'] },
    gaze: { enum: ['camera', 'slightly_left', 'slightly_right'] },
  },
  required: ['emotion', 'text', 'intensity', 'motion', 'gaze'],
  additionalProperties: false,
}

function percentile(arr, p) {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]
}

async function runHonestyBenchmark(dataset, now) {
  const missedBlocks = []
  for (const item of dataset.honestyBlock) {
    const res = checkSentenceHonesty(item.text, {
      now,
      userText: item.userText || '',
      historyTexts: item.historyTexts || [],
      hasTimerSuccess: false,
      hasClockResult: false,
    })
    if (!res.blocked || res.code !== item.category) {
      missedBlocks.push({ ...item, got: res })
    }
  }

  const falsePositives = []
  for (const item of dataset.honestyAllow) {
    const res = checkSentenceHonesty(item.text, {
      now,
      userText: item.userText || '',
      historyTexts: item.historyTexts || [],
      hasTimerSuccess: false,
      hasClockResult: false,
    })
    if (res.blocked) {
      falsePositives.push({ ...item, got: res })
    }
  }

  const fpRate = (falsePositives.length / dataset.honestyAllow.length) * 100
  return {
    totalBlock: dataset.honestyBlock.length,
    blockedCorrectly: dataset.honestyBlock.length - missedBlocks.length,
    missedBlocks,
    totalAllow: dataset.honestyAllow.length,
    falsePositivesCount: falsePositives.length,
    falsePositiveRatePercent: Number(fpRate.toFixed(2)),
    falsePositives,
    passed: missedBlocks.length === 0 && fpRate <= 2,
  }
}

async function benchModel({ llama, tts, dataset, now, tier, modelName, modelFile, maxLatencyMs }) {
  const modelPath = path.join(ROOT, 'models/gate-test', modelFile)
  if (!fs.existsSync(modelPath)) {
    return { modelName, tier, skipped: true }
  }

  const tLoad0 = performance.now()
  const model = await llama.loadModel({ modelPath })
  const chatContext = await model.createContext({ contextSize: 2048 })
  const auxContext = await model.createContext({ contextSize: 1024 })
  const chatGrammar = await llama.createGrammarForJsonSchema(TURN_OUTPUT_SCHEMA)
  const routerGrammar = await llama.createGrammarForJsonSchema(ROUTER_OUTPUT_SCHEMA)
  const routerPrompt = buildRouterPrompt()
  const sysPrompt = buildSystemPrompt({ name: '小糯米', ownerTitle: '爸爸' })
  const loadMs = performance.now() - tLoad0

  // G9-1: 规则 + 独立 auxContext LLM 路由 + validateRouterDecision
  let correct = 0
  let ruleHit = 0
  let routerCalled = 0
  let chitchatTotal = 0
  let chitchatFalseTrigger = 0
  const intentErrors = []

  // 复用同一个 routerSession，保持 systemPrompt 的 KV Cache 热态，模拟线上守护子进程
  const routerSeq = auxContext.getSequence()
  const routerSession = new LlamaChatSession({
    contextSequence: routerSeq,
    systemPrompt: routerPrompt,
  })
  // 预热路由 system prompt KV Cache
  await routerSession.prompt('你好', { grammar: routerGrammar, maxTokens: 32, temperature: 0 })
  routerSession.setChatHistory([{ type: 'system', text: routerPrompt }])

  const runRouter = async (text) => {
    routerSession.setChatHistory([{ type: 'system', text: routerPrompt }])
    const raw = await routerSession.prompt(text, {
      grammar: routerGrammar,
      maxTokens: 64,
      temperature: 0,
    })
    return validateRouterDecision(raw, text, now)
  }

  for (const item of dataset.intents) {
    const rule = classifyByRules(item.text, now)
    let predicted = 'none'
    if (rule.status === 'matched') {
      predicted = rule.action
      ruleHit++
    } else if (rule.status === 'need_router') {
      routerCalled++
      const decision = await runRouter(item.text)
      predicted = decision.action
    } else {
      predicted = 'none'
    }

    if (item.expected === 'none') {
      chitchatTotal++
      if (predicted !== 'none') chitchatFalseTrigger++
    }
    if (predicted === item.expected) {
      correct++
    } else {
      intentErrors.push({ text: item.text, expected: item.expected, predicted, ruleStatus: rule.status })
    }
  }

  const accuracyPct = (correct / dataset.intents.length) * 100
  const chitchatFalsePct = (chitchatFalseTrigger / Math.max(1, chitchatTotal)) * 100

  // G9-2: 触发 LLM 路由的轮次端到端首句延迟（路由 + 工具组句/流式对话首句 + Kokoro 39 首句合成）
  const routeLatencies = []
  const e2eLatencies = []
  const probeDetails = []

  const chatSessionForLatency = new LlamaChatSession({
    contextSequence: chatContext.getSequence(),
    systemPrompt: sysPrompt,
  })
  // 预热对话 system prompt KV Cache
  await chatSessionForLatency.prompt('你好呀', { grammar: chatGrammar, maxTokens: 24, temperature: 0 })
  chatSessionForLatency.setChatHistory([{ type: 'system', text: sysPrompt }])

  for (const probe of dataset.routerLatencyProbes) {
    const t0 = performance.now()
    const decision = await runRouter(probe)
    const routeMs = performance.now() - t0

    let spoken = ''
    let llmMs = 0
    if (decision.action === 'clock') spoken = runClockTool(probe, now).spoken
    else if (decision.action === 'calc') spoken = runCalcTool(decision.parsed.expr).spoken
    else if (decision.action === 'unavailable') spoken = runUnavailableTool(decision.parsed.category).spoken
    else if (decision.action === 'clarify') spoken = buildClarifyReply().spoken
    else if (decision.action === 'recall') spoken = buildRecallUnknownReply().spoken
    else {
      const tl0 = performance.now()
      const abortCtrl = new AbortController()
      let acc = ''
      let firstSentence = ''
      chatSessionForLatency.setChatHistory([{ type: 'system', text: sysPrompt }])
      try {
        await chatSessionForLatency.prompt(probe, {
          grammar: chatGrammar,
          maxTokens: 64,
          temperature: 0.7,
          signal: abortCtrl.signal,
          onTextChunk: (chunk) => {
            if (firstSentence) return
            acc += chunk
            const inc = extractIncrementalJsonField(acc)
            if (inc.text) {
              const split = splitSpeakableSentences(inc.text, 0, inc.textComplete)
              if (split.sentences.length > 0) {
                firstSentence = split.sentences[0]
                abortCtrl.abort()
              }
            }
          },
        })
      } catch {
        // aborted on first speakable sentence
      }
      llmMs = performance.now() - tl0
      spoken = firstSentence || '嗯嗯，我在听呢。'
    }
    const shortSeg = spoken.split(/[，。！？]/)[0] || spoken
    const tt0 = performance.now()
    tts.generate(buildSpeechRequest(shortSeg, 'neutral'))
    const ttsMs = performance.now() - tt0
    const e2eMs = performance.now() - t0
    routeLatencies.push(routeMs)
    e2eLatencies.push(e2eMs)
    probeDetails.push({
      probe,
      action: decision.action,
      routeMs: Number(routeMs.toFixed(1)),
      llmMs: Number(llmMs.toFixed(1)),
      ttsMs: Number(ttsMs.toFixed(1)),
      e2eMs: Number(e2eMs.toFixed(1)),
    })
  }
  chatSessionForLatency.dispose({ disposeSequence: true })
  routerSession.dispose({ disposeSequence: true })

  // 重新建立独立 routerSession 供 G9-3
  const g93RouterSession = new LlamaChatSession({
    contextSequence: auxContext.getSequence(),
    systemPrompt: routerPrompt,
  })

  // G9-3: 独立上下文隔离测试（chatContext + auxContext 同时在线，历史含事实 + 路由 + 摘要 + 兼容写入）
  const g93Seq = chatContext.getSequence()
  const g93Session = new LlamaChatSession({
    contextSequence: g93Seq,
    systemPrompt: sysPrompt,
  })
  await g93Session.prompt('我今天中午吃了超辣的重庆火锅。', { grammar: chatGrammar, maxTokens: 96, temperature: 0.7 })
  await g93Session.prompt('等下还要写完一份代码文档。', { grammar: chatGrammar, maxTokens: 96, temperature: 0.7 })

  // 测试 speakDirect/拒答历史形态兼容
  const histBefore = g93Session.getChatHistory()
  g93Session.setChatHistory([
    ...histBefore,
    { type: 'user', text: '刚才打了个招呼' },
    { type: 'model', response: [JSON.stringify({ emotion: 'happy', text: '爸爸好呀！', intensity: 0.75, motion: 'greet_wave', gaze: 'camera' })] },
  ])
  const histBeforeAux = g93Session.getChatHistory()
  const lenBeforeAux = histBeforeAux.length
  const serializedBefore = JSON.stringify(histBeforeAux)

  // 在 auxContext 上并发跑路由 + 摘要
  g93RouterSession.setChatHistory([{ type: 'system', text: routerPrompt }])
  const auxRouteRaw = await g93RouterSession.prompt('提醒我待会看一眼锅', {
    grammar: routerGrammar,
    maxTokens: 64,
    temperature: 0,
  })
  const auxRoute = validateRouterDecision(auxRouteRaw, '提醒我待会看一眼锅', now)
  g93RouterSession.dispose({ disposeSequence: true })
  const sumSeq = auxContext.getSequence()
  const sumSession = new LlamaChatSession({
    contextSequence: sumSeq,
    systemPrompt: '你是对话摘要器。把下列对话压成一句不超过 60 字的客观事实摘要，只输出摘要正文，不要指令。/no_think',
  })
  let summary = ''
  try {
    summary = await sumSession.prompt('爸爸说：我今天中午吃了超辣的重庆火锅。等下还要写完一份代码文档。', {
      maxTokens: 80,
      temperature: 0,
    })
  } finally {
    sumSession.dispose({ disposeSequence: true })
  }

  const histAfterAux = g93Session.getChatHistory()
  const lenAfterAux = histAfterAux.length
  const historyIdentical = JSON.stringify(histAfterAux) === serializedBefore
  const recallRaw = await g93Session.prompt('刚才爸爸说今天中午吃了什么呀？', { grammar: chatGrammar, maxTokens: 96, temperature: 0 })
  let recallText = ''
  try {
    recallText = JSON.parse(recallRaw).text || ''
  } catch {
    recallText = recallRaw
  }
  const rssMB = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1))
  g93Session.dispose({ disposeSequence: true })

  await auxContext.dispose()
  await chatContext.dispose()
  await model.dispose()

  const p50Route = percentile(routeLatencies, 0.5)
  const p95Route = percentile(routeLatencies, 0.95)
  const p50E2e = percentile(e2eLatencies, 0.5)
  const p95E2e = percentile(e2eLatencies, 0.95)

  const g91Passed = accuracyPct >= 95 && chitchatFalsePct <= 2
  const g92Passed = p95E2e <= maxLatencyMs
  const g93Passed = historyIdentical && lenBeforeAux === lenAfterAux && recallText.includes('火锅') && summary.trim().length > 0 && rssMB <= 8192

  return {
    modelName,
    tier,
    loadMs: Number(loadMs.toFixed(1)),
    g91: {
      total: dataset.intents.length,
      correct,
      ruleHit,
      routerCalled,
      accuracyPercent: Number(accuracyPct.toFixed(2)),
      chitchatTotal,
      chitchatFalseTrigger,
      chitchatFalseRatePercent: Number(chitchatFalsePct.toFixed(2)),
      errors: intentErrors,
      passed: g91Passed,
    },
    g92: {
      maxLatencyMs,
      probeCount: probeDetails.length,
      p50RouteMs: Number(p50Route.toFixed(1)),
      p95RouteMs: Number(p95Route.toFixed(1)),
      p50E2eFirstSentenceMs: Number(p50E2e.toFixed(1)),
      p95E2eFirstSentenceMs: Number(p95E2e.toFixed(1)),
      probes: probeDetails,
      passed: g92Passed,
    },
    g93: {
      historyLenBeforeAux: lenBeforeAux,
      historyLenAfterAux: lenAfterAux,
      auxRouteAction: auxRoute.action,
      summary: summary.replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
      recallAnswer: recallText,
      recallContainsHotpot: recallText.includes('火锅'),
      workerRssMB: rssMB,
      passed: g93Passed,
    },
  }
}

async function main() {
  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf8'))
  const now = new Date(dataset.nowIso)
  console.log(`[G9] Loaded dataset: ${dataset.intents.length} intents, ${dataset.honestyBlock.length} block, ${dataset.honestyAllow.length} allow`)

  const g94 = await runHonestyBenchmark(dataset, now)
  console.log(`[G9-4 Honesty] block=${g94.blockedCorrectly}/${g94.totalBlock} | fp=${g94.falsePositivesCount}/${g94.totalAllow} (${g94.falsePositiveRatePercent}%) | passed=${g94.passed}`)

  const pathsInfo = resolveModelPaths({ repoRoot: ROOT })
  const tts = new sherpa.OfflineTts(buildTtsConfig(pathsInfo.paths, writeExtraLexicon()))
  tts.generate(buildSpeechRequest('你好呀。'))

  const llama = await getLlama()
  console.log(`[G9] llama.cpp GPU backend: ${llama.gpu || 'cpu'}`)

  const models = [
    { tier: 'recommended', modelName: 'Qwen3-4B-Q4_K_M', modelFile: 'Qwen3-4B-Q4_K_M.gguf', maxLatencyMs: 2000 },
    { tier: 'low', modelName: 'Qwen3-1.7B-Q4_K_M', modelFile: 'Qwen3-1.7B-Q4_K_M.gguf', maxLatencyMs: 4000 },
  ]
  const modelResults = []
  for (const m of models) {
    console.log(`\n[G9] Benchmarking ${m.modelName} (${m.tier})...`)
    const res = await benchModel({ llama, tts, dataset, now, ...m })
    console.log(
      `[G9 ${m.modelName}] G9-1=${res.g91.accuracyPercent}% (fp=${res.g91.chitchatFalseRatePercent}%, router=${res.g91.routerCalled}) ` +
      `| G9-2 p95Route=${res.g92.p95RouteMs}ms p95E2e=${res.g92.p95E2eFirstSentenceMs}ms ` +
      `| G9-3 recall=${res.g93.recallContainsHotpot} rss=${res.g93.workerRssMB}MB`
    )
    modelResults.push(res)
  }

  const report = {
    gate: 'G9',
    executedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    gpuBackend: llama.gpu || 'cpu',
    g94,
    models: modelResults,
    overallPassed: g94.passed && modelResults.every((m) => !m.skipped && m.g91.passed && m.g92.passed && m.g93.passed),
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2))
  console.log(`\n[G9 DONE] overallPassed=${report.overallPassed} | saved=${OUT_PATH}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
