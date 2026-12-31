const MIN_TIMER_MS = 10 * 1000
const MAX_TIMER_MS = 2 * 60 * 60 * 1000

const CN_DIGITS = Object.freeze({
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  两: 2,
  贰: 2,
  三: 3,
  叁: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陆: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
})

const CN_SMALL_UNITS = Object.freeze({
  十: 10,
  拾: 10,
  百: 100,
  佰: 100,
  千: 1000,
  仟: 1000,
})

const CN_BIG_UNITS = Object.freeze({
  万: 10000,
  亿: 100000000,
})

const INT_TO_CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/**
 * 将中文数字、阿拉伯数字或口语混合写法解析为数值。
 * 支持：零/〇~亿、十/十五/三十七/三百二/两百五/一千二/三点五/负五/半/一刻钟。
 * @param {string} raw
 * @returns {number | null}
 */
function parseChineseNumber(raw) {
  let s = String(raw || '').trim()
  if (!s) return null
  s = s.replace(/[,，\s]+/g, '')

  let sign = 1
  if (s.startsWith('负') || s.startsWith('-') || s.startsWith('−')) {
    sign = -1
    s = s.slice(1)
  } else if (s.startsWith('+') || s.startsWith('正')) {
    s = s.slice(1)
  }
  if (!s) return null

  if (s === '半' || s === '一半') return sign * 0.5
  if (s === '一刻' || s === '一刻钟') return sign * 15
  if (s === '两刻' || s === '二刻' || s === '两刻钟') return sign * 30
  if (s === '三刻' || s === '三刻钟') return sign * 45

  // 纯阿拉伯数字
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const val = Number(s)
    return Number.isFinite(val) ? sign * val : null
  }

  // 阿拉伯数字 + 万 / 亿（如 1.5万、2亿）
  const arabBig = s.match(/^(\d+(?:\.\d+)?)(万|亿)$/)
  if (arabBig) {
    return sign * Number(arabBig[1]) * CN_BIG_UNITS[arabBig[2]]
  }

  // 处理口语「一个半」/「两块半」/「X点半」中的「半」不在这里展开，仅处理「X又半」/「X半」
  const halfMatch = s.match(/^(.+?)个?半$/)
  if (halfMatch && halfMatch[1]) {
    const base = parseChineseNumber(halfMatch[1])
    if (base !== null) return sign * (base + 0.5)
  }

  // 小数部分：三点五 / 三点零五
  let frac = 0
  const dotParts = s.split(/[点.．]/)
  if (dotParts.length > 2) return null
  const intPart = dotParts[0]
  if (dotParts.length === 2) {
    const fracStr = dotParts[1]
    if (!fracStr) return null
    let decDigits = ''
    for (const ch of fracStr) {
      if (/\d/.test(ch)) {
        decDigits += ch
      } else if (Object.hasOwn(CN_DIGITS, ch)) {
        decDigits += String(CN_DIGITS[ch])
      } else {
        return null
      }
    }
    frac = Number(`0.${decDigits}`)
    if (!Number.isFinite(frac)) return null
  }

  const intVal = intPart ? parseChineseInteger(intPart) : 0
  if (intVal === null) return null
  const result = sign * (intVal + frac)
  return Number.isFinite(result) ? result : null
}

/**
 * 解析中文或混合整数部分（不含小数点和符号）。
 * @param {string} s
 * @returns {number | null}
 */
function parseChineseInteger(s) {
  if (!s) return null
  if (/^\d+$/.test(s)) return Number(s)

  // 全由中文数字字符逐位构成且无单位（如「一二三」「二零二六」）
  let hasUnit = false
  for (const ch of s) {
    if (Object.hasOwn(CN_SMALL_UNITS, ch) || Object.hasOwn(CN_BIG_UNITS, ch)) {
      hasUnit = true
      break
    }
  }
  if (!hasUnit) {
    let digits = ''
    for (const ch of s) {
      if (/\d/.test(ch)) digits += ch
      else if (Object.hasOwn(CN_DIGITS, ch)) digits += String(CN_DIGITS[ch])
      else return null
    }
    return digits ? Number(digits) : null
  }

  // 含单位解析，支持口语缩略（如「三百二」= 320，「两百五」= 250，「一千二」= 1200，「二万五」= 25000）
  let total = 0
  let section = 0
  let currentNum = null
  let lastUnit = 0
  let sawZero = false

  for (const ch of s) {
    if (/\d/.test(ch)) {
      currentNum = currentNum === null ? Number(ch) : currentNum * 10 + Number(ch)
      sawZero = currentNum === 0
      continue
    }
    if (Object.hasOwn(CN_DIGITS, ch)) {
      const d = CN_DIGITS[ch]
      if (d === 0) {
        sawZero = true
        currentNum = 0
      } else {
        currentNum = d
        sawZero = false
      }
      continue
    }
    if (Object.hasOwn(CN_SMALL_UNITS, ch)) {
      const unit = CN_SMALL_UNITS[ch]
      const val = currentNum === null ? 1 : currentNum
      section += val * unit
      currentNum = null
      lastUnit = unit
      sawZero = false
      continue
    }
    if (Object.hasOwn(CN_BIG_UNITS, ch)) {
      const big = CN_BIG_UNITS[ch]
      if (currentNum !== null) {
        section += currentNum
        currentNum = null
      }
      if (section === 0) section = 1
      total += section * big
      section = 0
      lastUnit = big
      sawZero = false
      continue
    }
    return null
  }

  if (currentNum !== null) {
    // 「三百二」「一千二」「二万五」省略末位单位
    if (!sawZero && currentNum > 0 && currentNum < 10 && lastUnit >= 100) {
      section += currentNum * (lastUnit / 10)
    } else {
      section += currentNum
    }
  }

  return total + section
}

/**
 * 解析中文折扣表达式为小数乘数（如「八五折」→ 0.85，「8.5折」→ 0.85，「八折」→ 0.8，「对折/半价」→ 0.5）。
 * @param {string} raw
 * @returns {number | null}
 */
function parseDiscountFactor(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, '')
  if (!s) return null
  if (/^(对折|半价|五折|5折)$/.test(s)) return 0.5

  const body = s.replace(/^打/, '').replace(/折$/, '')
  if (!body) return null

  // 阿拉伯数字：8.5 → 0.85，85 → 0.85，8 → 0.8，7.5 → 0.75
  if (/^\d+(?:\.\d+)?$/.test(body)) {
    const val = Number(body)
    if (!Number.isFinite(val) || val <= 0) return null
    if (val < 10) return Number((val / 10).toPrecision(12))
    if (val <= 100) return Number((val / 100).toPrecision(12))
    return null
  }

  // 中文带小数点：八点五 → 0.85
  if (/[点.．]/.test(body)) {
    const val = parseChineseNumber(body)
    if (val === null || val <= 0 || val > 10) return null
    return Number((val / 10).toPrecision(12))
  }

  // 中文连写：八五 → 0.85，八 → 0.8，七五 → 0.75，九八 → 0.98
  let digits = ''
  for (const ch of body) {
    if (!Object.hasOwn(CN_DIGITS, ch)) return null
    digits += String(CN_DIGITS[ch])
  }
  if (!digits || digits.length > 2) return null
  if (digits.length === 1) {
    const v = Number(digits)
    return v > 0 ? Number((v / 10).toPrecision(12)) : null
  }
  const v = Number(digits)
  return v > 0 && v < 100 ? Number((v / 100).toPrecision(12)) : null
}

/**
 * 解析百分比表达式为小数（如「百分之二十」→ 0.2，「20%」→ 0.2）。
 * @param {string} raw
 * @returns {number | null}
 */
function parsePercentFactor(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, '')
  if (!s) return null
  const pctSuffix = s.match(/^(.+?)[%％]$/)
  if (pctSuffix) {
    const val = parseChineseNumber(pctSuffix[1])
    return val === null ? null : Number((val / 100).toPrecision(12))
  }
  const pctPrefix = s.match(/^百分之(.+)$/)
  if (pctPrefix) {
    const val = parseChineseNumber(pctPrefix[1])
    return val === null ? null : Number((val / 100).toPrecision(12))
  }
  return null
}

/**
 * 判断时间段修饰词与小时数字组合后的 24 小时制小时值。
 * @param {number} hour
 * @param {string} period
 * @returns {number}
 */
function resolvePeriodHour(hour, period) {
  if (!Number.isFinite(hour)) return NaN
  const p = String(period || '')
  if (hour >= 13 && hour <= 23) return hour
  if (/(凌晨|半夜)/.test(p)) {
    return hour === 12 ? 0 : hour
  }
  if (/(早上|早晨|上午|清早|清晨)/.test(p)) {
    return hour === 12 ? 0 : hour
  }
  if (/中午/.test(p)) {
    return hour >= 1 && hour <= 4 ? hour + 12 : hour
  }
  if (/(下午|傍晚|晚上|夜里|今晚|明晚|后晚)/.test(p)) {
    if (hour >= 1 && hour <= 11) return hour + 12
    if (hour === 12 && /(晚上|夜里|半夜|今晚)/.test(p)) return 0
    return hour
  }
  return hour
}

/**
 * 解析倒计时时长或绝对时刻。
 * 区分 duration（10s..2h）、too_short（<10s）、too_long（>2h 或跨天）、recurring（重复）、none。
 * @param {string} text
 * @param {Date | number} [nowInput]
 * @returns {{ kind: 'duration', durationMs: number, absolute?: boolean } | { kind: 'too_short' } | { kind: 'too_long' } | { kind: 'recurring' } | { kind: 'none' }}
 */
function parseDurationMs(text, nowInput = Date.now()) {
  const s = String(text || '').trim()
  if (!s) return { kind: 'none' }

  const now = nowInput instanceof Date ? nowInput : new Date(nowInput)

  // 1. 重复周期直接标为 recurring
  if (/(每天|每日|天天|每周|每星期|每礼拜|每月|每年|工作日|每隔\s*[一二两三四五六七八九十百\d]+\s*(?:天|周|月|小时|分钟))/.test(s)) {
    return { kind: 'recurring' }
  }

  // 2. 跨天日期词（明天、后天、大后天、下周、下个月、X月Y日）
  const hasFutureDay = /(明天|明日|明早|明晚|后天|大后天|下周|下个星期|下礼拜|下个月|明年)/.test(s)
  const hasExplicitDate = /(\d{1,2}|[一二三四五六七八九十]+)\s*月\s*(\d{1,2}|[一二三四五六七八九十]+)\s*[日号]/.test(s)
  if (hasFutureDay || hasExplicitDate) {
    return { kind: 'too_long' }
  }

  // 3. 相对时长解析（支持复合写法：1小时20分、两分半、一个半小时、一刻钟、半小时、10分钟、30秒）
  const numTok = '[零〇一二两三四五六七八九十百千点\\.．\\d]+'
  let matchedRelative = false
  let totalSec = 0

  // 优先匹配特殊短语
  const halfHourMatch = s.match(new RegExp(`(${numTok})\\s*个\\s*半\\s*(?:小时|钟头)`))
  if (halfHourMatch) {
    const h = parseChineseNumber(halfHourMatch[1])
    if (h !== null && h >= 0) {
      matchedRelative = true
      totalSec += (h + 0.5) * 3600
    }
  } else {
    if (/半\s*(?:个)?\s*(?:小时|钟头)/.test(s) && !/点半/.test(s)) {
      matchedRelative = true
      totalSec += 1800
    }
    const hourMatch = s.match(new RegExp(`(${numTok})\\s*(?:个)?\\s*(?:小时|钟头)`))
    if (hourMatch) {
      const h = parseChineseNumber(hourMatch[1])
      if (h !== null && h >= 0) {
        matchedRelative = true
        totalSec += h * 3600
      }
    }
  }

  // 一刻钟 / 三刻钟
  const quarterMatch = s.match(/([一二两三123])\s*刻钟?/)
  if (quarterMatch) {
    const q = parseChineseNumber(quarterMatch[1])
    if (q !== null && q > 0) {
      matchedRelative = true
      totalSec += q * 900
    }
  }

  // 分钟（避免匹配「几点几分」中的分钟）
  const hasClockPoint = /(?:[零〇一二两三四五六七八九十\d]{1,3})\s*[:：点]\s*(?:半|一刻|三刻|[零〇一二两三四五六七八九十\d]{0,3}\s*分?)/.test(s)
  const relMinContext = /(分钟|分半|分种|分后|分之后|分左右|分叫|分提醒|小时|钟头)/.test(s)
  if (!hasClockPoint || relMinContext) {
    const minHalfMatch = s.match(new RegExp(`(${numTok})\\s*分\\s*半`))
    if (minHalfMatch) {
      const m = parseChineseNumber(minHalfMatch[1])
      if (m !== null && m >= 0) {
        matchedRelative = true
        totalSec += (m + 0.5) * 60
      }
    } else {
      // 半分钟
      if (/半\s*分钟/.test(s)) {
        matchedRelative = true
        totalSec += 30
      } else {
        const minMatch = s.match(new RegExp(`(${numTok})\\s*分钟`))
        if (minMatch) {
          const m = parseChineseNumber(minMatch[1])
          if (m !== null && m >= 0) {
            matchedRelative = true
            totalSec += m * 60
          }
        } else if (totalSec > 0) {
          // 1小时20分
          const shortMinMatch = s.match(new RegExp(`(?:小时|钟头)\\s*(${numTok})\\s*分(?!钟)`))
          if (shortMinMatch) {
            const m = parseChineseNumber(shortMinMatch[1])
            if (m !== null && m >= 0) {
              matchedRelative = true
              totalSec += m * 60
            }
          }
        } else {
          // 十分后 / 五分后提醒
          const shortMinAfter = s.match(new RegExp(`(${numTok})\\s*分(?:后|之后|钟后)`))
          if (shortMinAfter) {
            const m = parseChineseNumber(shortMinAfter[1])
            if (m !== null && m >= 0) {
              matchedRelative = true
              totalSec += m * 60
            }
          }
        }
      }
    }
  }

  // 秒
  if (/半\s*秒/.test(s)) {
    matchedRelative = true
    totalSec += 0.5
  } else {
    const secMatch = s.match(new RegExp(`(${numTok})\\s*秒(?:钟)?`))
    if (secMatch) {
      const sec = parseChineseNumber(secMatch[1])
      if (sec !== null && sec >= 0) {
        matchedRelative = true
        totalSec += sec
      }
    }
  }

  // 「X天」「三天后」等超长相对时长
  const dayRelMatch = s.match(new RegExp(`(${numTok})\\s*天(?:后|之后|以后)`))
  if (dayRelMatch && !matchedRelative) {
    return { kind: 'too_long' }
  }

  if (matchedRelative) {
    const durationMs = Math.round(totalSec * 1000)
    if (durationMs <= 0) return { kind: 'none' }
    if (durationMs < MIN_TIMER_MS) return { kind: 'too_short' }
    if (durationMs > MAX_TIMER_MS) return { kind: 'too_long' }
    return { kind: 'duration', durationMs }
  }

  // 4. 当天绝对时刻：下午六点 / 晚上8点半 / 18:30 / 今天下午五点十分
  const absRegex =
    /(凌晨|半夜|早上|早晨|上午|清早|清晨|中午|下午|傍晚|晚上|夜里|今晚)?\s*([零〇一二两三四五六七八九十\d]{1,3})\s*(?:([:：])\s*(\d{1,2})|点\s*(半|一刻|三刻|([零〇一二两三四五六七八九十\d]{1,3})\s*分?|整)?)/
  const absMatch = s.match(absRegex)
  if (absMatch) {
    const period = absMatch[1] || ''
    const rawHour = parseChineseNumber(absMatch[2])
    if (rawHour === null || rawHour < 0 || rawHour > 23) return { kind: 'none' }

    let minute = 0
    if (absMatch[3]) {
      minute = Number(absMatch[4])
    } else if (absMatch[5] === '半') {
      minute = 30
    } else if (absMatch[5] === '一刻') {
      minute = 15
    } else if (absMatch[5] === '三刻') {
      minute = 45
    } else if (absMatch[6]) {
      const m = parseChineseNumber(absMatch[6])
      if (m === null) return { kind: 'none' }
      minute = m
    }
    if (!Number.isFinite(minute) || minute < 0 || minute > 59) return { kind: 'none' }

    let hour24 = resolvePeriodHour(rawHour, period)
    if (!Number.isFinite(hour24) || hour24 < 0 || hour24 > 23) return { kind: 'none' }

    const target = new Date(now.getTime())
    target.setHours(hour24, minute, 0, 0)

    // 没有指定上午/下午时，如果 1..11 点已经过了但 +12h 还在未来，按 12 小时制往后推
    if (target.getTime() <= now.getTime()) {
      if (!period && rawHour >= 1 && rawHour <= 11 && hour24 < 12) {
        const pmTarget = new Date(target.getTime())
        pmTarget.setHours(hour24 + 12, minute, 0, 0)
        if (pmTarget.getTime() > now.getTime()) {
          const diffMs = pmTarget.getTime() - now.getTime()
          return diffMs <= MAX_TIMER_MS
            ? { kind: 'duration', durationMs: diffMs, absolute: true }
            : { kind: 'too_long' }
        }
      }
      // 已经过了今天的该时刻，视为明天的提醒 → 超过 2 小时
      target.setDate(target.getDate() + 1)
    }

    const diffMs = target.getTime() - now.getTime()
    if (diffMs < MIN_TIMER_MS) return { kind: 'too_short' }
    if (diffMs > MAX_TIMER_MS) return { kind: 'too_long' }
    return { kind: 'duration', durationMs: diffMs, absolute: true }
  }

  return { kind: 'none' }
}

/**
 * 将 0..99999 的非负整数转成自然中文读法（口语用「两」修饰量词时由调用方传 preferLiang）。
 * @param {number} n
 * @param {boolean} [preferLiang]
 * @returns {string}
 */
function integerToChinese(n, preferLiang = false) {
  const num = Math.floor(Math.abs(n))
  if (num === 0) return '零'
  if (num === 2 && preferLiang) return '两'
  if (num < 10) return INT_TO_CN[num]
  if (num < 20) {
    return num === 10 ? '十' : `十${INT_TO_CN[num - 10]}`
  }
  if (num < 100) {
    const tens = Math.floor(num / 10)
    const ones = num % 10
    return `${INT_TO_CN[tens]}十${ones ? INT_TO_CN[ones] : ''}`
  }
  if (num < 1000) {
    const hundreds = Math.floor(num / 100)
    const rest = num % 100
    const hPrefix = hundreds === 2 && preferLiang ? '两' : INT_TO_CN[hundreds]
    if (rest === 0) return `${hPrefix}百`
    if (rest < 10) return `${hPrefix}百零${INT_TO_CN[rest]}`
    const tens = Math.floor(rest / 10)
    const ones = rest % 10
    return `${hPrefix}百${INT_TO_CN[tens]}十${ones ? INT_TO_CN[ones] : ''}`
  }
  return String(num)
}

/**
 * 将毫秒转成口语中文时长（如「十分钟」「一分三十秒」「一小时二十分钟」）。
 * @param {number} ms
 * @returns {string}
 */
function formatSpokenDuration(ms) {
  const totalSec = Math.max(0, Math.round(Number(ms || 0) / 1000))
  if (totalSec === 0) return '零秒'
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60

  if (hours > 0 && mins === 30 && secs === 0) {
    return `${integerToChinese(hours, true)}个半小时`
  }
  const parts = []
  if (hours > 0) parts.push(`${integerToChinese(hours, true)}个小时`)
  if (mins > 0) {
    if (hours > 0 && secs === 0) parts.push(`${integerToChinese(mins, true)}分`)
    else parts.push(`${integerToChinese(mins, true)}分钟`)
  }
  if (secs > 0) {
    if (hours > 0 && mins === 0) parts.push(`零${integerToChinese(secs)}秒`)
    else parts.push(`${integerToChinese(secs)}秒`)
  }
  return parts.join('')
}

/**
 * 格式化计算结果数字：消除浮点尾差，最多保留两位小数并去除多余尾零。
 * @param {number} value
 * @returns {string}
 */
function formatCalcResult(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  const rounded = Math.round((num + Number.EPSILON * (num >= 0 ? 1 : -1)) * 100) / 100
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  if (Number.isInteger(normalized)) return String(normalized)
  return normalized.toFixed(2).replace(/\.?0+$/, '')
}

/**
 * 将数值格式化为适合口语播报的文本（保留最多两位小数并去尾零，避免读音怪异）。
 * @param {number} value
 * @returns {string}
 */
function formatSpokenNumber(value) {
  const str = formatCalcResult(value)
  if (!str) return ''
  return str.startsWith('-') ? `负${str.slice(1)}` : str
}

module.exports = {
  MIN_TIMER_MS,
  MAX_TIMER_MS,
  parseChineseNumber,
  parseDiscountFactor,
  parsePercentFactor,
  parseDurationMs,
  integerToChinese,
  formatSpokenDuration,
  formatCalcResult,
  formatSpokenNumber,
}
