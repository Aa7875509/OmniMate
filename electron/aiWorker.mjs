import { createRequire } from 'module'
import { getLlama, LlamaChatSession } from 'node-llama-cpp'

const require = createRequire(import.meta.url)
const sherpa = require('sherpa-onnx-node')
const {
  SAFE_REFUSAL,
  cleanSpeechText,
  extractIncrementalJsonField,
  isSafetyBlocked,
  sanitizeTurnOutput,
  splitSpeakableSentences,
} = require('./dialogueGuard.js')
const {
  buildChatHistoryEntries,
  buildSystemPrompt,
  normalizePersona,
} = require('./persona.js')
const { LlmApiError, createRemoteSession } = require('./remoteLlm.js')
const {
  buildSpeechRequest,
  buildTtsConfig,
  getPlaybackSampleRate,
  writeExtraLexicon,
} = require('./voiceProfile.js')
const { net } = require('electron')

const TURN_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    emotion: {
      enum: [
        'neutral',
        'happy',
        'shy',
        'relaxed',
        'thinking',
        'sad',
        'pout',
        'surprised',
        'sleepy',
        'proud',
      ],
    },
    text: { type: 'string' },
    intensity: { type: 'number' },
    motion: {
      enum: [
        'none',
        'idle_look_curious',
        'greet_wave',
        'nod_agree',
        'happy_hop',
        'think_tilt',
        'shy_fidget',
        'pout_down',
        'sleepy_yawn',
      ],
    },
    gaze: { enum: ['camera', 'slightly_left', 'slightly_right'] },
  },
  required: ['emotion', 'text', 'intensity', 'motion', 'gaze'],
  additionalProperties: false,
}

// 外部接口没有本地 grammar 约束，需在提示词里写清输出格式
const REMOTE_FORMAT_PROMPT = `只输出一个 JSON 对象，不要 Markdown 或其他文字。
emotion 可选：${TURN_OUTPUT_SCHEMA.properties.emotion.enum.join('、')}
motion 可选：${TURN_OUTPUT_SCHEMA.properties.motion.enum.join('、')}
gaze 可选：${TURN_OUTPUT_SCHEMA.properties.gaze.enum.join('、')}
示例：{"emotion":"happy","text":"你回来啦！","intensity":0.8,"motion":"happy_hop","gaze":"camera"}`

const VAD_WINDOW = 512
const MIN_SPEECH_SAMPLES = 4000 // 250ms @ 16kHz
const MAX_PTT_SAMPLES = 16000 * 25 // 25s @ 16kHz
const MIN_PTT_AUDIO_SAMPLES = 1600 // 100ms @ 16kHz
const MAX_HISTORY_TURNS = 10

const post = (msg) => {
  if (process.parentPort) {
    process.parentPort.postMessage(msg)
  }
}

let ctx = null
let activePersona = normalizePersona(null)
let activeSystemPrompt = buildSystemPrompt(activePersona)
let activeGeneration = 1
let turnCounter = 0
let busyTurning = false
let activeAbort = null
let pcmPending = new Float32Array(0)
let vadWasActive = false
let pttActive = false
let pttChunks = []
let pttTotalSamples = 0
let historyTurns = 0
let activeTurn = Promise.resolve()

function appendFloat32(a, b) {
  if (!a.length) return b.slice()
  const merged = new Float32Array(a.length + b.length)
  merged.set(a, 0)
  merged.set(b, a.length)
  return merged
}

function concatFloat32Chunks(chunks) {
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Float32Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

function toInt16Bytes(floatSamples) {
  const pcm16 = new Int16Array(floatSamples.length)
  for (let i = 0; i < floatSamples.length; i++) {
    const s = Math.max(-1, Math.min(1, floatSamples[i]))
    pcm16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767)
  }
  return new Uint8Array(pcm16.buffer.slice(0))
}

function fromInt16Bytes(bytes) {
  if (!bytes || !bytes.byteLength) return new Float32Array(0)
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const aligned = new Uint8Array(u8.byteLength)
  aligned.set(u8)
  const count = Math.floor(aligned.byteLength / 2)
  const i16 = new Int16Array(aligned.buffer, 0, count)
  const f32 = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    f32[i] = i16[i] / 32768
  }
  return f32
}

/**
 * 用小糯米的声线合成一句话。
 * @param {string} text
 * @param {string} [emotion] 舞台情绪，用于微调语速
 */
function synthesizePcm16(text, emotion = 'neutral') {
  if (!ctx || !ctx.tts) return null
  const cleaned = cleanSpeechText(text)
  if (!cleaned || !/[\u4e00-\u9fa5a-zA-Z0-9]/.test(cleaned)) return null
  const audio = ctx.tts.generate(buildSpeechRequest(cleaned, emotion))
  if (!audio || !audio.samples || !audio.samples.length) return null
  const pcm16Bytes = toInt16Bytes(audio.samples)
  const sampleRate = getPlaybackSampleRate(audio.sampleRate)
  const durationMs = Math.round((audio.samples.length / sampleRate) * 1000)
  return {
    text: cleaned,
    pcm16Bytes,
    sampleRate,
    durationMs,
  }
}

function resetVadBuffer() {
  pcmPending = new Float32Array(0)
  if (vadWasActive) {
    vadWasActive = false
    post({ type: 'vad-state', active: false, generation: activeGeneration })
  }
  if (ctx && ctx.vad) {
    ctx.vad.reset()
  }
}

function applySessionHistory(rows = []) {
  if (!ctx || !ctx.session) return
  const cleanRows = Array.isArray(rows) ? rows : []
  const entries = buildChatHistoryEntries(activeSystemPrompt, cleanRows)
  try {
    ctx.session.setChatHistory(entries)
    historyTurns = cleanRows.filter((r) => r && r.role === 'assistant').length
    return
  } catch {
    // Fallback below
  }
  try {
    ctx.session.dispose({ disposeSequence: true })
  } catch {
    // ignore
  }
  ctx.session = new LlamaChatSession({
    contextSequence: ctx.context.getSequence(),
    systemPrompt: activeSystemPrompt,
  })
  if (cleanRows.length > 0) {
    try {
      ctx.session.setChatHistory(entries)
      historyTurns = cleanRows.filter((r) => r && r.role === 'assistant').length
      return
    } catch {
      // Keep clean session with updated system prompt
    }
  }
  historyTurns = 0
}

function trimSessionHistory() {
  if (!ctx || !ctx.session || historyTurns < MAX_HISTORY_TURNS) return
  try {
    const chatHistory = ctx.session.getChatHistory()
    // Keep system prompt + last 16 messages (8 recent turns) so 2048 context stays healthy
    if (Array.isArray(chatHistory) && chatHistory.length > 17) {
      const systemItem = { type: 'system', text: activeSystemPrompt }
      const tail = chatHistory.slice(-16)
      ctx.session.setChatHistory([systemItem, ...tail])
      historyTurns = Math.floor(tail.length / 2)
      return
    }
  } catch {
    // Fallback below
  }
  try {
    ctx.session.dispose({ disposeSequence: true })
    ctx.session = new LlamaChatSession({
      contextSequence: ctx.context.getSequence(),
      systemPrompt: activeSystemPrompt,
    })
    historyTurns = 0
  } catch {
    // Keep existing session if reset fails
  }
}

async function initModels(payload) {
  const { paths, llmName, persona, initialHistory, llm } = payload
  if (persona) {
    activePersona = normalizePersona(persona)
    activeSystemPrompt = buildSystemPrompt(activePersona)
  }
  const t0 = performance.now()

  // 1. Silero VAD (MIT)
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: paths.vadModel,
        threshold: 0.5,
        minSilenceDuration: 0.55,
        minSpeechDuration: 0.22,
        windowSize: VAD_WINDOW,
      },
      sampleRate: 16000,
      numThreads: 1,
      provider: 'cpu',
      debug: false,
    },
    30
  )

  // 2. SenseVoiceSmall-int8 ASR (FunASR v1.1 commercial)
  const asr = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: {
        model: paths.asrModel,
        language: 'zh',
        useInverseTextNormalization: 1,
      },
      tokens: paths.asrTokens,
      numThreads: 4,
      provider: 'cpu',
      debug: 0,
    },
  })

  // 3. Kokoro-82M v1.1-zh (Apache-2.0)
  const tts = new sherpa.OfflineTts(buildTtsConfig(paths, writeExtraLexicon()))
  // 预热一次，避免第一句问候明显偏慢
  tts.generate(buildSpeechRequest('你好呀。'))

  // 4a. 主人自填的外部大模型：不加载本地 LLM，节省内存
  if (llm && llm.provider === 'api') {
    const session = createRemoteSession({
      config: llm,
      // Electron 网络栈会遵循系统代理；不可用时回退 Node fetch
      fetchImpl: net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch,
      systemPrompt: activeSystemPrompt,
      formatPrompt: REMOTE_FORMAT_PROMPT,
    })
    ctx = { vad, asr, tts, session, llmName }
    if (Array.isArray(initialHistory) && initialHistory.length > 0) {
      applySessionHistory(initialHistory)
    }
    return {
      loadMs: Number((performance.now() - t0).toFixed(1)),
      rssMB: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      llmName,
      pid: process.pid,
    }
  }

  // 4b. Qwen3 GGUF (Apache-2.0) via node-llama-cpp
  const llama = await getLlama()
  const model = await llama.loadModel({ modelPath: paths.llmModel })
  const context = await model.createContext({ contextSize: 2048 })
  const grammar = await llama.createGrammarForJsonSchema(TURN_OUTPUT_SCHEMA)
  const session = new LlamaChatSession({
    contextSequence: context.getSequence(),
    systemPrompt: activeSystemPrompt,
  })

  ctx = { vad, asr, tts, llama, model, context, grammar, session, llmName }
  if (Array.isArray(initialHistory) && initialHistory.length > 0) {
    applySessionHistory(initialHistory)
  }
  return {
    loadMs: Number((performance.now() - t0).toFixed(1)),
    rssMB: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
    llmName,
    pid: process.pid,
  }
}

async function runSpeakDirect({ text, emotion = 'happy', generation }) {
  if (!ctx || generation !== activeGeneration) return
  const turnId = `greet-${++turnCounter}`
  busyTurning = true
  try {
    const safeEmotion = isSafetyBlocked(text) ? SAFE_REFUSAL.emotion : emotion
    const safeText = isSafetyBlocked(text) ? SAFE_REFUSAL.text : text
    const synth = synthesizePcm16(safeText, safeEmotion)
    if (synth && generation === activeGeneration) {
      post({
        type: 'speech-chunk',
        turnId,
        generation,
        idx: 0,
        text: synth.text,
        emotion: safeEmotion,
        motion: 'greet_wave',
        sampleRate: synth.sampleRate,
        pcm16Bytes: synth.pcm16Bytes,
        durationMs: synth.durationMs,
      })
    }
    post({
      type: 'turn-done',
      turnId,
      generation,
      text: synth ? synth.text : safeText,
      emotion: safeEmotion,
      intensity: 0.75,
      motion: 'greet_wave',
      gaze: 'camera',
      safetyBlocked: isSafetyBlocked(text),
    })
  } finally {
    busyTurning = false
  }
}

/** 新一轮开始前先终止上一轮，避免慢请求期间主人的新消息被丢弃。 */
async function startTurn(args) {
  if (busyTurning) {
    if (activeAbort) activeAbort.abort()
    await activeTurn
  }
  activeTurn = runTurn(args)
  return activeTurn
}

async function runTurn({ text, source, generation, silent = false }) {
  const userText = String(text || '').trim()
  if (!ctx || !userText || generation !== activeGeneration || busyTurning) return

  const turnId = `turn-${++turnCounter}`
  busyTurning = true
  resetVadBuffer()

  const emitRefusal = () => {
    if (!silent) {
      const synth = synthesizePcm16(SAFE_REFUSAL.text, SAFE_REFUSAL.emotion)
      if (synth && generation === activeGeneration) {
        post({
          type: 'speech-chunk',
          turnId,
          generation,
          idx: 0,
          text: synth.text,
          emotion: SAFE_REFUSAL.emotion,
          motion: SAFE_REFUSAL.motion,
          sampleRate: synth.sampleRate,
          pcm16Bytes: synth.pcm16Bytes,
          durationMs: synth.durationMs,
        })
      }
    }
    post({
      type: 'turn-done',
      turnId,
      generation,
      userText,
      source,
      ...SAFE_REFUSAL,
    })
  }

  try {
    // 1. Pre-filter safety guardrail (cannot be overridden by prompt/persona)
    if (isSafetyBlocked(userText)) {
      emitRefusal()
      return
    }

    post({ type: 'thinking', turnId, generation, userText, source })
    trimSessionHistory()

    const abortCtrl = new AbortController()
    activeAbort = abortCtrl

    let acc = ''
    let streamedEmotion = null
    let spokenOffset = 0
    let chunkIdx = 0
    let firstSentenceSent = false
    let safetyTripped = false

    const emitSentence = (sentence, emo) => {
      if (generation !== activeGeneration || safetyTripped) return
      if (isSafetyBlocked(sentence)) {
        safetyTripped = true
        abortCtrl.abort()
        emitRefusal()
        return
      }
      if (silent) return
      const synth = synthesizePcm16(sentence, emo || streamedEmotion || 'neutral')
      if (!synth || generation !== activeGeneration) return
      firstSentenceSent = true
      post({
        type: 'speech-chunk',
        turnId,
        generation,
        idx: chunkIdx++,
        text: synth.text,
        emotion: emo || streamedEmotion || 'neutral',
        motion: 'none',
        sampleRate: synth.sampleRate,
        pcm16Bytes: synth.pcm16Bytes,
        durationMs: synth.durationMs,
      })
    }

    let raw = ''
    try {
      raw = await ctx.session.prompt(userText, {
        grammar: ctx.grammar,
        maxTokens: 140,
        temperature: 0.7,
        signal: abortCtrl.signal,
        onTextChunk: (chunk) => {
          if (generation !== activeGeneration || safetyTripped) return
          acc += chunk
          const inc = extractIncrementalJsonField(acc)
          if (inc.emotion && !streamedEmotion) {
            streamedEmotion = inc.emotion
          }
          if (!firstSentenceSent && inc.text) {
            if (isSafetyBlocked(inc.text)) {
              safetyTripped = true
              abortCtrl.abort()
              emitRefusal()
              return
            }
            const split = splitSpeakableSentences(inc.text, spokenOffset, inc.textComplete)
            if (split.sentences.length > 0) {
              // 网络分片可能一次带来多句，须全部播报，否则会跳句
              for (const s of split.sentences) emitSentence(s, streamedEmotion || 'neutral')
              spokenOffset = split.nextOffset
            }
          }
        },
      })
    } catch (err) {
      if (abortCtrl.signal.aborted || generation !== activeGeneration || safetyTripped) {
        return
      }
      throw err
    } finally {
      if (activeAbort === abortCtrl) activeAbort = null
    }

    if (generation !== activeGeneration || safetyTripped) return

    // 2. Post-filter safety guardrail & performance protocol sanitization
    const sanitized = sanitizeTurnOutput(raw, activePersona)
    if (sanitized.safetyBlocked) {
      if (!firstSentenceSent) {
        emitRefusal()
      } else {
        post({ type: 'turn-done', turnId, generation, userText, source, ...sanitized })
      }
      return
    }

    // 3. Synthesize remaining sentences cleanly in order
    if (!silent) {
      const tail = splitSpeakableSentences(sanitized.text, spokenOffset, true)
      for (const s of tail.sentences) {
        if (generation !== activeGeneration) return
        emitSentence(s, sanitized.emotion)
      }
    }

    historyTurns += 1
    post({
      type: 'turn-done',
      turnId,
      generation,
      userText,
      source,
      ...sanitized,
    })
  } catch (err) {
    if (generation === activeGeneration) {
      post({
        type: 'turn-error',
        turnId,
        generation,
        error: String(err && err.message ? err.message : err),
        userMessage: err instanceof LlmApiError ? err.message : null,
      })
    }
  } finally {
    busyTurning = false
    activeAbort = null
  }
}

function resetPttBuffer() {
  pttActive = false
  pttChunks = []
  pttTotalSamples = 0
}

function finalizePttSpeech(generation, reason = 'released') {
  const chunks = pttChunks
  resetPttBuffer()
  if (!ctx || generation !== activeGeneration) return
  const merged = concatFloat32Chunks(chunks)
  if (merged.length < MIN_PTT_AUDIO_SAMPLES) {
    post({ type: 'ptt-empty', reason: 'no-audio', generation })
    return
  }
  const stream = ctx.asr.createStream()
  stream.acceptWaveform({ sampleRate: 16000, samples: merged })
  ctx.asr.decode(stream)
  const result = ctx.asr.getResult(stream)
  const transcript = String((result && result.text) || '').trim()
  const normalizedLen = transcript.replace(/[\s\p{P}\p{S}]/gu, '').length
  if (normalizedLen < 1) {
    post({ type: 'ptt-empty', reason: 'empty', generation })
    return
  }
  post({ type: 'asr-result', text: transcript, generation, reason })
  void startTurn({ text: transcript, source: 'voice', generation })
}

function handleAudioChunk(msg) {
  if (!ctx) return
  if (msg.generation !== activeGeneration) return
  const f32 = fromInt16Bytes(msg.pcm16Bytes)
  if (!f32.length) return

  if (pttActive) {
    pttChunks.push(f32)
    pttTotalSamples += f32.length
    if (pttTotalSamples >= MAX_PTT_SAMPLES) {
      post({ type: 'ptt-auto-stop', reason: 'max-duration', generation: activeGeneration })
      finalizePttSpeech(activeGeneration, 'max-duration')
    }
    return
  }

  if (busyTurning) return

  pcmPending = appendFloat32(pcmPending, f32)
  let offset = 0
  while (offset + VAD_WINDOW <= pcmPending.length) {
    const frame = pcmPending.subarray(offset, offset + VAD_WINDOW)
    offset += VAD_WINDOW
    ctx.vad.acceptWaveform(frame)

    const detected = Boolean(ctx.vad.isDetected())
    if (detected !== vadWasActive) {
      vadWasActive = detected
      post({ type: 'vad-state', active: detected, generation: activeGeneration })
    }

    const segments = []
    while (!ctx.vad.isEmpty()) {
      const seg = ctx.vad.front(false)
      ctx.vad.pop()
      if (seg && seg.samples && seg.samples.length > 0) {
        segments.push(seg.samples)
      }
    }

    if (segments.length > 0) {
      if (vadWasActive) {
        vadWasActive = false
        post({ type: 'vad-state', active: false, generation: activeGeneration })
      }
      const merged = concatFloat32Chunks(segments)
      if (merged.length >= MIN_SPEECH_SAMPLES) {
        const stream = ctx.asr.createStream()
        stream.acceptWaveform({ sampleRate: 16000, samples: merged })
        ctx.asr.decode(stream)
        const result = ctx.asr.getResult(stream)
        const transcript = String((result && result.text) || '').trim()
        const normalizedLen = transcript.replace(/[\s\p{P}\p{S}]/gu, '').length
        if (normalizedLen >= 2) {
          pcmPending = new Float32Array(0)
          post({ type: 'asr-result', text: transcript, generation: activeGeneration })
          void startTurn({ text: transcript, source: 'voice', generation: activeGeneration })
          return
        }
      }
    }
  }
  pcmPending = offset > 0 ? pcmPending.slice(offset) : pcmPending
}

if (process.parentPort) {
  process.parentPort.on('message', async (e) => {
    const msg = e.data
    if (!msg || typeof msg !== 'object') return

    try {
      if (msg.type === 'init') {
        if (typeof msg.generation === 'number') activeGeneration = msg.generation
        const info = await initModels(msg)
        post({ type: 'ready', ...info })
      } else if (msg.type === 'audio-chunk') {
        handleAudioChunk(msg)
      } else if (msg.type === 'chat-text') {
        if (typeof msg.generation === 'number' && msg.generation >= activeGeneration) {
          activeGeneration = msg.generation
        }
        await startTurn({
          text: msg.text,
          source: 'text',
          generation: msg.generation ?? activeGeneration,
          silent: Boolean(msg.silent),
        })
      } else if (msg.type === 'speak-direct') {
        if (typeof msg.generation === 'number' && msg.generation >= activeGeneration) {
          activeGeneration = msg.generation
        }
        await runSpeakDirect({
          text: msg.text,
          emotion: msg.emotion || 'happy',
          generation: msg.generation ?? activeGeneration,
        })
      } else if (msg.type === 'configure-session') {
        if (msg.persona) {
          activePersona = normalizePersona(msg.persona)
          activeSystemPrompt = buildSystemPrompt(activePersona)
        }
        if (ctx && ctx.session) {
          if (msg.resetHistory) {
            applySessionHistory(Array.isArray(msg.initialHistory) ? msg.initialHistory : [])
          } else {
            try {
              const existing = ctx.session.getChatHistory()
              const tail = Array.isArray(existing) ? existing.slice(1) : []
              ctx.session.setChatHistory([{ type: 'system', text: activeSystemPrompt }, ...tail])
            } catch {
              applySessionHistory([])
            }
          }
        }
      } else if (msg.type === 'clear-history') {
        if (ctx && ctx.session) {
          applySessionHistory([])
        } else {
          historyTurns = 0
        }
      } else if (msg.type === 'ptt-start') {
        if (typeof msg.generation === 'number' && msg.generation >= activeGeneration) {
          activeGeneration = msg.generation
        }
        if (activeAbort) {
          activeAbort.abort()
          activeAbort = null
        }
        resetVadBuffer()
        pttActive = true
        pttChunks = []
        pttTotalSamples = 0
      } else if (msg.type === 'ptt-stop') {
        if (msg.discardTooShort || !pttActive) {
          resetPttBuffer()
        } else {
          finalizePttSpeech(msg.generation ?? activeGeneration, msg.reason || 'released')
        }
      } else if (msg.type === 'ptt-cancel') {
        resetPttBuffer()
      } else if (msg.type === 'vad-reset') {
        resetVadBuffer()
      } else if (msg.type === 'cancel') {
        if (typeof msg.generation === 'number') {
          activeGeneration = Math.max(activeGeneration, msg.generation)
        }
        if (activeAbort) {
          activeAbort.abort()
          activeAbort = null
        }
        resetPttBuffer()
        resetVadBuffer()
      }
    } catch (err) {
      post({
        type: 'fatal',
        error: String(err && err.stack ? err.stack : err),
      })
    }
  })
}
