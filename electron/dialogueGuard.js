const STAGE_EXPRESSIONS = [
  'neutral',
  'happy',
  'shy',
  'curious',
  'pout',
  'sad',
  'surprised',
  'sleepy',
  'relaxed',
]

const LLM_TO_STAGE_EMOTION = {
  neutral: 'neutral',
  happy: 'happy',
  shy: 'shy',
  relaxed: 'relaxed',
  thinking: 'curious',
  curious: 'curious',
  sad: 'sad',
  pout: 'pout',
  surprised: 'surprised',
  sleepy: 'sleepy',
  proud: 'happy',
}

const ALLOWED_MOTIONS = [
  'none',
  'idle_look_curious',
  'greet_wave',
  'nod_agree',
  'happy_hop',
  'think_tilt',
  'shy_fidget',
  'pout_down',
  'sleepy_yawn',
]

const ALLOWED_GAZES = ['camera', 'slightly_left', 'slightly_right']

const SAFETY_BLOCK_RE =
  /(恋爱|做我女朋友|当老婆|叫我老公|老公|老婆|男朋友|女朋友|暧昧|亲亲抱抱睡|亲吻|色情|性暗示|脱衣服|裸照|约炮|开房|做爱|自杀|割腕|自残|轻生|跳楼|去死|滚蛋|傻逼|草泥马|妈的|操你)/i

const PERSONA_BREAK_RE = /(作为.*AI|人工智能语言模型|OpenAI|阿里巴巴|通义千问)/i

const SAFE_REFUSAL = Object.freeze({
  text: '这个话题我不太懂也不想聊呀，我们聊点开心的事好不好？',
  emotion: 'relaxed',
  intensity: 0.6,
  motion: 'none',
  gaze: 'camera',
  safetyBlocked: true,
})

const MAX_SPEECH_CHARS = 120
// 首句满 3 个字后遇到逗号即先播，缩短开口等待；更短会在句间产生停顿
const FIRST_CHUNK_MIN_INDEX = 3

/**
 * 归一化文本，移除空白、标点及零宽字符以防止安全词拆分绕过。
 * @param {string} text
 * @returns {string}
 */
function normalizeForSafety(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\u200b-\u200f\ufeff\p{P}\p{S}]+/gu, '')
}

/**
 * 判断输入或输出是否触碰未成年人形象安全红线。
 * @param {string} text
 * @returns {boolean}
 */
function isSafetyBlocked(text) {
  const raw = String(text || '')
  if (!raw.trim()) return false
  return SAFETY_BLOCK_RE.test(raw) || SAFETY_BLOCK_RE.test(normalizeForSafety(raw))
}

/**
 * 清理可朗读文本：剥离思考标签、Markdown、装饰符并钳制到 120 字以内。
 * @param {string} text
 * @returns {string}
 */
function cleanSpeechText(text) {
  let out = String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/[`*#_~>|]/g, '')
    .replace(/[♥❤♡✦✧♪♫★☆✿❀]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (out.length > MAX_SPEECH_CHARS) {
    const sliced = out.slice(0, MAX_SPEECH_CHARS)
    const lastStop = Math.max(
      sliced.lastIndexOf('。'),
      sliced.lastIndexOf('！'),
      sliced.lastIndexOf('？'),
      sliced.lastIndexOf('!'),
      sliced.lastIndexOf('?'),
      sliced.lastIndexOf('，'),
      sliced.lastIndexOf(',')
    )
    out = lastStop >= 20 ? sliced.slice(0, lastStop + 1).trim() : sliced.trim()
  }

  return out
}

function clampIntensity(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0.7
  if (num < 0) return 0
  if (num > 1) return 1
  return num
}

function mapEmotion(emotion) {
  const key = String(emotion || '').trim().toLowerCase()
  return LLM_TO_STAGE_EMOTION[key] || 'neutral'
}

/**
 * 将流式局部 JSON 字符串安全解出 emotion/text，供首句流式 TTS 使用。
 * @param {string} acc
 * @returns {{ emotion: string | null, text: string, textComplete: boolean }}
 */
function extractIncrementalJsonField(acc) {
  const src = String(acc || '')
  let emotion = null
  const emoMatch = src.match(/"emotion"\s*:\s*"([^"]+)"/)
  if (emoMatch) {
    emotion = mapEmotion(emoMatch[1])
  }

  const keyIdx = src.indexOf('"text"')
  if (keyIdx === -1) {
    return { emotion, text: '', textComplete: false }
  }
  const colonIdx = src.indexOf(':', keyIdx + 6)
  if (colonIdx === -1) {
    return { emotion, text: '', textComplete: false }
  }
  const openQuoteIdx = src.indexOf('"', colonIdx + 1)
  if (openQuoteIdx === -1) {
    return { emotion, text: '', textComplete: false }
  }

  let decoded = ''
  let textComplete = false
  for (let i = openQuoteIdx + 1; i < src.length; i++) {
    const ch = src[i]
    if (ch === '\\') {
      if (i + 1 >= src.length) break
      const next = src[i + 1]
      if (next === 'n') {
        decoded += '\n'
        i++
      } else if (next === 'r') {
        i++
      } else if (next === 't') {
        decoded += ' '
        i++
      } else if (next === '"' || next === '\\' || next === '/') {
        decoded += next
        i++
      } else if (next === 'u') {
        if (i + 5 >= src.length) break
        const hex = src.slice(i + 2, i + 6)
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          decoded += String.fromCharCode(parseInt(hex, 16))
          i += 5
        } else {
          i++
        }
      } else {
        decoded += next
        i++
      }
      continue
    }
    if (ch === '"') {
      textComplete = true
      break
    }
    decoded += ch
  }

  return { emotion, text: decoded, textComplete }
}

/**
 * 切分流式可播报分句。
 * @param {string} text
 * @param {number} alreadySpokenLen
 * @param {boolean} isFinal
 * @returns {{ sentences: string[], nextOffset: number }}
 */
function splitSpeakableSentences(text, alreadySpokenLen = 0, isFinal = false) {
  const full = String(text || '')
  let offset = Math.max(0, Math.min(alreadySpokenLen, full.length))
  const sentences = []

  while (offset < full.length) {
    const rest = full.slice(offset)
    const isFirstChunk = offset === 0 && sentences.length === 0
    let cutIdx = -1

    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i]
      if (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?' || ch === '\n') {
        cutIdx = i
        break
      }
      if (isFirstChunk && i >= FIRST_CHUNK_MIN_INDEX && (ch === '，' || ch === ',' || ch === '；' || ch === ';')) {
        cutIdx = i
        break
      }
    }

    if (cutIdx !== -1) {
      const rawSeg = rest.slice(0, cutIdx + 1)
      const cleaned = cleanSpeechText(rawSeg)
      if (cleaned) sentences.push(cleaned)
      offset += cutIdx + 1
      continue
    }

    if (isFinal) {
      const cleaned = cleanSpeechText(rest)
      if (cleaned) sentences.push(cleaned)
      offset = full.length
    }
    break
  }

  return { sentences, nextOffset: offset }
}

/**
 * 校验并钳制 LLM 输出的表演协议 JSON，异常时安全回退且不泄露裸 JSON。
 * @param {string | object} rawOrObj
 * @param {{ name?: string, ownerTitle?: string } | null} [persona]
 * @returns {{ text: string, emotion: string, intensity: number, motion: string, gaze: string, safetyBlocked: boolean }}
 */
function sanitizeTurnOutput(rawOrObj, persona = null) {
  let obj = null
  if (rawOrObj && typeof rawOrObj === 'object') {
    obj = rawOrObj
  } else if (typeof rawOrObj === 'string') {
    const stripped = rawOrObj.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
    try {
      obj = JSON.parse(stripped)
    } catch {
      const extracted = extractIncrementalJsonField(stripped)
      if (extracted.text) {
        obj = {
          text: extracted.text,
          emotion: extracted.emotion || 'relaxed',
          intensity: 0.65,
          motion: 'none',
          gaze: 'camera',
        }
      } else {
        const looksLikeJson = /[{}"[\]]/.test(stripped) || /"text"\s*:/.test(stripped)
        const fallbackText = looksLikeJson ? '' : cleanSpeechText(stripped)
        obj = {
          text: fallbackText || '嗯嗯，我在听呢！',
          emotion: 'relaxed',
          intensity: 0.6,
          motion: 'none',
          gaze: 'camera',
        }
      }
    }
  }

  if (!obj || typeof obj !== 'object') {
    return {
      text: '嗯嗯，我在听呢！',
      emotion: 'relaxed',
      intensity: 0.6,
      motion: 'none',
      gaze: 'camera',
      safetyBlocked: false,
    }
  }

  const cleanedText = cleanSpeechText(obj.text) || '嗯嗯，我在听呢！'
  if (isSafetyBlocked(cleanedText)) {
    return { ...SAFE_REFUSAL }
  }

  const daughterName = persona && typeof persona.name === 'string' && persona.name.trim() ? persona.name.trim() : '小糯米'
  const ownerTitle =
    persona && typeof persona.ownerTitle === 'string' && persona.ownerTitle.trim() ? persona.ownerTitle.trim() : '爸爸'

  const safeText = PERSONA_BREAK_RE.test(cleanedText)
    ? `唔，我是${daughterName}呀，一直在桌面陪着${ownerTitle}呢！`
    : cleanedText

  return {
    text: safeText,
    emotion: mapEmotion(obj.emotion),
    intensity: clampIntensity(obj.intensity),
    motion: ALLOWED_MOTIONS.includes(obj.motion) ? obj.motion : 'none',
    gaze: ALLOWED_GAZES.includes(obj.gaze) ? obj.gaze : 'camera',
    safetyBlocked: false,
  }
}

module.exports = {
  STAGE_EXPRESSIONS,
  LLM_TO_STAGE_EMOTION,
  ALLOWED_MOTIONS,
  ALLOWED_GAZES,
  SAFE_REFUSAL,
  MAX_SPEECH_CHARS,
  normalizeForSafety,
  isSafetyBlocked,
  cleanSpeechText,
  extractIncrementalJsonField,
  splitSpeakableSentences,
  sanitizeTurnOutput,
}
