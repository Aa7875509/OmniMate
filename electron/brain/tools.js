const { formatSpokenDate, formatSpokenTime, formatSpokenWeekday } = require('./context')
const {
  formatCalcResult,
  formatSpokenDuration,
  formatSpokenNumber,
  parseChineseNumber,
  parseDiscountFactor,
  parseDurationMs,
  parsePercentFactor,
} = require('./numbers')

const MAX_CALC_EXPR_LEN = 100
const MAX_TIMER_LABEL_CHARS = 30

const FIXED_HOLIDAYS = Object.freeze([
  { name: '元旦', aliases: /(元旦|跨年那天|新年第一天)/, month: 1, day: 1 },
  { name: '情人节', aliases: /情人节/, month: 2, day: 14 },
  { name: '植树节', aliases: /植树节/, month: 3, day: 12 },
  { name: '劳动节', aliases: /(劳动节|五一)/, month: 5, day: 1 },
  { name: '儿童节', aliases: /(儿童节|六一)/, month: 6, day: 1 },
  { name: '教师节', aliases: /教师节/, month: 9, day: 10 },
  { name: '国庆节', aliases: /(国庆节|国庆|十一)/, month: 10, day: 1 },
  { name: '圣诞节', aliases: /(圣诞节|圣诞)/, month: 12, day: 25 },
  { name: '跨年夜', aliases: /跨年夜/, month: 12, day: 31 },
])

const LUNAR_HOLIDAY_RE = /(春节|过年|除夕|大年初一|元宵|端午|中秋|清明|重阳|七夕|腊八|小年|农历|阴历|正月|初[一二三四五六七八九十])/

const UNAVAILABLE_TEMPLATES = Object.freeze({
  weather: [
    '我看不到外面的天气呀，帮我瞧瞧窗外好不好？',
    '我没法查天气呢，不知道外面晴还是雨呀。',
    '我住在电脑里看不见天呀，外面现在怎么样啦？',
  ],
  news: [
    '我连不上外面的新闻呀，有什么新鲜事讲给我听听嘛。',
    '我不知道今天的新闻呢，只能在这儿陪你聊聊天。',
    '我还没法看新闻呀，你有看到什么好玩的吗？',
  ],
  stock: [
    '我看不了股价和行情呀，这个帮不上忙呢。',
    '我连不上股市数据呀，没法帮你查涨跌哦。',
    '我还看不了股票和基金呢，你自己查一下好不好？',
  ],
  message: [
    '我没法替你发消息或打电话呀，你亲自联系好不好？',
    '我还不能操作聊天软件发信息呢。',
    '发消息这种事我做不到呀，怕发错就麻烦啦。',
  ],
  system_control: [
    '我不能帮你操作电脑或改文件呀，这个还是你亲自动手安心一点。',
    '我没法替你点按钮或控制外面的设备呢。',
    '我只能乖乖待在桌面上陪你，操作电脑这件事我做不到呀。',
  ],
  other: [
    '这个我连不上网也做不到呀，换个别的陪你聊好不好？',
    '这件事超出我的小本领啦，我现在还办不到呢。',
    '唔，这个我目前还不会做呀，抱歉啦。',
  ],
})

const CLARIFY_TEMPLATES = Object.freeze([
  '你说的是哪个呀？再说具体一点好不好？',
  '唔，是指哪件事呀？我有点没听明白。',
  '你说的这个具体是什么呀？跟我讲清楚一点嘛。',
])

const RECALL_UNKNOWN_TEMPLATES = Object.freeze([
  '我记不太清啦，再讲讲好不好？',
  '唔，这件事我暂时想不起来呀，你提醒我一下嘛。',
  '我现在的记忆里没有这段呀，再跟我说说吧。',
])

let templateCursor = 0

function pickTemplate(list, variantIndex) {
  if (!Array.isArray(list) || !list.length) return ''
  if (typeof variantIndex === 'number' && Number.isFinite(variantIndex)) {
    return list[((Math.floor(variantIndex) % list.length) + list.length) % list.length]
  }
  const idx = templateCursor % list.length
  templateCursor = (templateCursor + 1) % 100000
  return list[idx]
}

function makeToolResult({ ok, tool, reason = null, spoken, emotion = 'neutral', motion = 'none', meta = null }) {
  const res = {
    ok: Boolean(ok),
    tool,
    spoken: String(spoken || ''),
    emotion,
    motion,
  }
  if (reason) res.reason = reason
  if (meta && typeof meta === 'object') res.meta = meta
  return res
}

function diffDaysLocal(targetDate, nowDate) {
  const a = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()
  const b = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate()).getTime()
  return Math.round((b - a) / 86400000)
}

function formatDayDiffPhrase(name, diff) {
  if (diff === 0) return `今天就是${name}啦`
  if (diff === 1) return `明天就是${name}啦，只剩一天哦`
  if (diff === 2) return `后天就是${name}啦，还有两天哦`
  if (diff > 2) return `离${name}还有 ${diff} 天呀`
  return `${name}已经过去 ${Math.abs(diff)} 天啦`
}

/**
 * 执行本地时间与公历日期工具。
 * @param {string} query
 * @param {Date | number} [nowInput]
 * @param {{ variantIndex?: number }} [opts]
 */
function runClockTool(query, nowInput = Date.now(), opts = {}) {
  const q = String(query || '').trim()
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput)
  const v = opts.variantIndex

  // 1. 农历节日 / 农历日期诚实说明不会算
  if (LUNAR_HOLIDAY_RE.test(q)) {
    const spoken = pickTemplate(
      [
        '我还不会算农历呀，只能帮你查公历日期呢。',
        '农历的日子我还算不准呀，看公历的话我最拿手啦。',
        '唔，农历我还没学会算呢，你查一下日历好不好？',
      ],
      v
    )
    return makeToolResult({
      ok: false,
      tool: 'clock',
      reason: 'lunar_unsupported',
      spoken,
      emotion: 'shy',
      motion: 'think_tilt',
    })
  }

  // 2. 固定公历节日天数差
  for (const h of FIXED_HOLIDAYS) {
    if (h.aliases.test(q)) {
      let target = new Date(now.getFullYear(), h.month - 1, h.day)
      let diff = diffDaysLocal(target, now)
      if (diff < 0) {
        target = new Date(now.getFullYear() + 1, h.month - 1, h.day)
        diff = diffDaysLocal(target, now)
      }
      const phrase = formatDayDiffPhrase(h.name, diff)
      const spoken = pickTemplate([`${phrase}！`, `我算了一下，${phrase}。`, `${phrase}，期待吗？`], v)
      return makeToolResult({
        ok: true,
        tool: 'clock',
        spoken,
        emotion: diff <= 3 ? 'happy' : 'curious',
        motion: diff <= 3 ? 'happy_hop' : 'nod_agree',
        meta: { days: diff, holiday: h.name },
      })
    }
  }

  // 3. 指定公历日期差（X月Y日 / YYYY年X月Y日）
  const dateMatch = q.match(/(?:(\d{4})\s*年\s*)?([零〇一二三四五六七八九十\d]{1,2})\s*月\s*([零〇一二三四五六七八九十\d]{1,2})\s*[日号]/)
  if (dateMatch && /(还有|距离|距|剩|差|几天|多久|星期几|周几|礼拜几)/.test(q)) {
    const year = dateMatch[1] ? Number(dateMatch[1]) : now.getFullYear()
    const month = parseChineseNumber(dateMatch[2])
    const day = parseChineseNumber(dateMatch[3])
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let target = new Date(year, month - 1, day)
      if (target.getMonth() !== month - 1 || target.getDate() !== day) {
        return makeToolResult({
          ok: false,
          tool: 'clock',
          reason: 'invalid_date',
          spoken: '这个日期好像不存在呀，再说一次好不好？',
          emotion: 'curious',
          motion: 'think_tilt',
        })
      }
      if (/(星期几|周几|礼拜几)/.test(q)) {
        const wk = formatSpokenWeekday(target)
        const label = `${dateMatch[1] ? `${year}年` : ''}${formatSpokenDate(target)}`
        return makeToolResult({
          ok: true,
          tool: 'clock',
          spoken: `${label}是${wk}呀。`,
          emotion: 'happy',
          motion: 'nod_agree',
        })
      }
      let diff = diffDaysLocal(target, now)
      if (!dateMatch[1] && diff < 0) {
        target = new Date(year + 1, month - 1, day)
        diff = diffDaysLocal(target, now)
      }
      const label = formatSpokenDate(target)
      return makeToolResult({
        ok: true,
        tool: 'clock',
        spoken: `${formatDayDiffPhrase(label, diff)}。`,
        emotion: 'happy',
        motion: 'nod_agree',
        meta: { days: diff },
      })
    }
  }

  // 4. 相对日期（昨天/今天/明天/后天）星期或日期
  const relDays = [
    { re: /大前天/, offset: -3, label: '大前天' },
    { re: /前天/, offset: -2, label: '前天' },
    { re: /昨天/, offset: -1, label: '昨天' },
    { re: /大后天/, offset: 3, label: '大后天' },
    { re: /后天/, offset: 2, label: '后天' },
    { re: /明天/, offset: 1, label: '明天' },
  ]
  for (const r of relDays) {
    if (r.re.test(q)) {
      const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + r.offset)
      const wk = formatSpokenWeekday(target)
      const dt = formatSpokenDate(target)
      const spoken = /(星期几|周几|礼拜几)/.test(q)
        ? pickTemplate([`${r.label}是${wk}呀！`, `${r.label}是${dt}，${wk}哦。`, `${r.label}${wk}呢。`], v)
        : pickTemplate([`${r.label}是${dt}，${wk}呀。`, `${r.label}是${dt}哦。`, `${r.label}${dt}，${wk}呢。`], v)
      return makeToolResult({
        ok: true,
        tool: 'clock',
        spoken,
        emotion: 'happy',
        motion: 'nod_agree',
      })
    }
  }

  // 5. 今天星期几 / 几号 / 今年哪年
  const wantDate = /(几号|哪天|什么日子|日期|几月)/.test(q)
  const wantWeekday = /(星期几|周几|礼拜几)/.test(q)
  const wantYear = /(哪一年|什么年份|今年是)/.test(q)
  const wantTime = /(几点|时间|钟点|多少点)/.test(q)

  if (wantYear && !wantDate && !wantWeekday && !wantTime) {
    return makeToolResult({
      ok: true,
      tool: 'clock',
      spoken: `今年是${now.getFullYear()}年呀。`,
      emotion: 'happy',
      motion: 'nod_agree',
    })
  }

  if ((wantDate || wantWeekday) && !wantTime) {
    const dt = formatSpokenDate(now)
    const wk = formatSpokenWeekday(now)
    const spoken =
      wantDate && wantWeekday
        ? `今天是${dt}，${wk}呀。`
        : wantWeekday
          ? pickTemplate([`今天是${wk}呀！`, `今天${wk}啦。`, `现在是${wk}哦。`], v)
          : pickTemplate([`今天是${dt}，${wk}呀。`, `今天${dt}啦。`, `今天是${dt}哦。`], v)
    return makeToolResult({
      ok: true,
      tool: 'clock',
      spoken,
      emotion: 'happy',
      motion: 'nod_agree',
    })
  }

  // 6. 默认：当前时刻
  const spokenTime = formatSpokenTime(now)
  const spoken = pickTemplate(
    [`现在${spokenTime}啦。`, `现在是${spokenTime}呀。`, `我看看，已经${spokenTime}啦。`],
    v
  )
  return makeToolResult({
    ok: true,
    tool: 'clock',
    spoken,
    emotion: 'happy',
    motion: 'nod_agree',
    meta: { timeText: spokenTime },
  })
}

/**
 * 将中文口语算式规范化为可解析的四则表达式（只含数字、小数点、+ - * / ( )）。
 * @param {string} raw
 * @returns {{ expr: string, prefixText: string, ok: boolean, reason?: string }}
 */
function normalizeCalcExpression(raw) {
  let s = String(raw || '').trim()
  if (!s) return { ok: false, expr: '', prefixText: '', reason: 'empty' }
  if (s.length > MAX_CALC_EXPR_LEN) {
    return { ok: false, expr: '', prefixText: '', reason: 'too_long' }
  }

  // 1. 折扣特殊句式：「328块打八五折」「三百二十八打8.5折」「100元打对折」
  const discMatch = s.match(
    /([零〇一二两三四五六七八九十百千万亿点\.．\d]+)\s*(?:块|元|块钱)?\s*打\s*(对折|半价|[零〇一二三四五六七八九点\.．\d]{1,4}\s*折?)/
  )
  if (discMatch) {
    const price = parseChineseNumber(discMatch[1])
    const factor = parseDiscountFactor(discMatch[2])
    if (price !== null && factor !== null) {
      const unit = /块|元/.test(discMatch[0]) ? '块' : ''
      const discLabel = discMatch[2].endsWith('折') || /(对折|半价)/.test(discMatch[2]) ? discMatch[2] : `${discMatch[2]}折`
      return {
        ok: true,
        expr: `${price}*${factor}`,
        prefixText: `${formatSpokenNumber(price)}${unit}打${discLabel}`,
      }
    }
  }

  // 2. 简单减法应用题：「五个苹果吃两个还剩几个」「有10颗糖吃掉3颗」
  const wordSub = s.match(
    /([零〇一二两三四五六七八九十百千万点\d]+)\s*[个颗块只本张支杯瓶袋件元]\s*[\u4e00-\u9fa5]{0,4}(?:吃掉?|拿走|用掉?|花掉?|送给?别人?|卖掉?|少掉?|去掉?|减掉?)\s*(?:了)?\s*([零〇一二两三四五六七八九十百千万点\d]+)/
  )
  if (wordSub) {
    const a = parseChineseNumber(wordSub[1])
    const b = parseChineseNumber(wordSub[2])
    if (a !== null && b !== null) {
      return { ok: true, expr: `${a}-${b}`, prefixText: '' }
    }
  }

  // 3. 简单加法应用题：「3个苹果再买5个」
  const wordAdd = s.match(
    /([零〇一二两三四五六七八九十百千万点\d]+)\s*[个颗块只本张支杯瓶袋件元]\s*[\u4e00-\u9fa5]{0,4}(?:再买|又买|加上?|又拿|再拿|多了)\s*(?:了)?\s*([零〇一二两三四五六七八九十百千万点\d]+)/
  )
  if (wordAdd) {
    const a = parseChineseNumber(wordAdd[1])
    const b = parseChineseNumber(wordAdd[2])
    if (a !== null && b !== null) {
      return { ok: true, expr: `${a}+${b}`, prefixText: '' }
    }
  }

  // 4. 去除问答前后缀，保留核心表达式
  s = s
    .replace(/^(?:请问|帮我|给我|算一下|算一算|计算一下|计算|告诉我|考考你)?[\s，,：:]*/g, '')
    .replace(/(?:等于多少|是多少|等于几|是几|得多少|结果是多少|怎么算|算出来|[?？=＝。！!]+)+$/g, '')
    .replace(/\s+/g, '')

  // 5. 「A 的 B% / A 的百分之 B」
  s = s.replace(
    /([零〇一二两三四五六七八九十百千万亿点\.．\d]+)的(百分之[零〇一二两三四五六七八九十百点\.．\d]+|[零〇一二两三四五六七八九十百点\.．\d]+[%％])/g,
    (_, base, pct) => {
      const b = parseChineseNumber(base)
      const p = parsePercentFactor(pct)
      return b !== null && p !== null ? `(${b}*${p})` : _
    }
  )

  // 6. 括号与运算符归一化
  s = s
    .replace(/[（【\[]/g, '(')
    .replace(/[）】\]]/g, ')')
    .replace(/乘以|乘上|乘|×|x(?=\d)|X(?=\d)|\*/g, '*')
    .replace(/除以|除|÷|\//g, '/')
    .replace(/加上|加|＋/g, '+')
    .replace(/减去|减|－|—/g, '-')

  // 7. 替换独立的百分比与中文数字词元
  s = s.replace(/百分之([零〇一二两三四五六七八九十百点\.．\d]+)|([零〇一二两三四五六七八九十百点\.．\d]+)[%％]/g, (m) => {
    const p = parsePercentFactor(m)
    return p === null ? m : String(p)
  })

  s = s.replace(/[零〇一二两三四五六七八九十百千万亿点\.．\d]+/g, (tok) => {
    const num = parseChineseNumber(tok)
    return num === null ? tok : String(num)
  })

  // 8. 严格校验只含安全算术字符
  if (!/^[0-9+\-*/().]+$/.test(s)) {
    return { ok: false, expr: s, prefixText: '', reason: 'invalid' }
  }
  if (s.length > MAX_CALC_EXPR_LEN) {
    return { ok: false, expr: s, prefixText: '', reason: 'too_long' }
  }
  return { ok: true, expr: s, prefixText: '' }
}

/**
 * 手写递归下降四则运算解析器（严格禁止 eval / Function）。
 * 支持 + - * / ( ) 及一元正负号。
 * @param {string} expr
 * @returns {{ ok: true, value: number } | { ok: false, reason: 'div_zero' | 'overflow' | 'syntax' }}
 */
function evaluateArithmetic(expr) {
  const src = String(expr || '')
  let pos = 0
  let depth = 0
  let divZero = false
  let syntaxErr = false

  function peek() {
    return src[pos]
  }

  function parseExpr() {
    let left = parseTerm()
    while (!syntaxErr && !divZero && (peek() === '+' || peek() === '-')) {
      const op = src[pos++]
      const right = parseTerm()
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  function parseTerm() {
    let left = parseFactor()
    while (!syntaxErr && !divZero && (peek() === '*' || peek() === '/')) {
      const op = src[pos++]
      const right = parseFactor()
      if (op === '/') {
        if (Math.abs(right) === 0) {
          divZero = true
          return NaN
        }
        left /= right
      } else {
        left *= right
      }
    }
    return left
  }

  function parseFactor() {
    if (peek() === '+') {
      pos++
      return parseFactor()
    }
    if (peek() === '-') {
      pos++
      return -parseFactor()
    }
    if (peek() === '(') {
      depth++
      if (depth > 32) {
        syntaxErr = true
        return NaN
      }
      pos++
      const val = parseExpr()
      if (peek() !== ')') {
        syntaxErr = true
        return NaN
      }
      pos++
      depth--
      return val
    }
    const start = pos
    let dotCount = 0
    while (pos < src.length && (/\d/.test(src[pos]) || src[pos] === '.')) {
      if (src[pos] === '.') dotCount++
      if (dotCount > 1) {
        syntaxErr = true
        return NaN
      }
      pos++
    }
    if (pos === start) {
      syntaxErr = true
      return NaN
    }
    const numStr = src.slice(start, pos)
    if (numStr === '.') {
      syntaxErr = true
      return NaN
    }
    return Number(numStr)
  }

  const value = parseExpr()
  if (divZero) return { ok: false, reason: 'div_zero' }
  if (syntaxErr || pos !== src.length || Number.isNaN(value)) {
    return { ok: false, reason: 'syntax' }
  }
  if (!Number.isFinite(value) || Math.abs(value) > 1e15) {
    return { ok: false, reason: 'overflow' }
  }
  return { ok: true, value }
}

/**
 * 执行本地算数工具。
 * @param {string} exprText
 * @param {{ variantIndex?: number }} [opts]
 */
function runCalcTool(exprText, opts = {}) {
  const v = opts.variantIndex
  const raw = String(exprText || '').trim()
  if (raw.length > MAX_CALC_EXPR_LEN) {
    return makeToolResult({
      ok: false,
      tool: 'calc',
      reason: 'too_long',
      spoken: pickTemplate(
        ['这个算式太长啦，我掰着手指头算不过来呀。', '算式太长啦，拆短一点再问我好不好？', '好长一串数字呀，我算不过来呢。'],
        v
      ),
      emotion: 'shy',
      motion: 'think_tilt',
    })
  }

  const norm = normalizeCalcExpression(raw)
  if (!norm.ok) {
    const reason = norm.reason || 'invalid'
    const spoken =
      reason === 'too_long'
        ? '这个算式太长啦，我掰着手指头算不过来呀。'
        : pickTemplate(['这个我没听懂怎么算呀，再说清楚一点好不好？', '唔，没太明白这个算式呢。'], v)
    return makeToolResult({
      ok: false,
      tool: 'calc',
      reason,
      spoken,
      emotion: 'curious',
      motion: 'think_tilt',
    })
  }

  const evaluated = evaluateArithmetic(norm.expr)
  if (!evaluated.ok) {
    if (evaluated.reason === 'div_zero') {
      return makeToolResult({
        ok: false,
        tool: 'calc',
        reason: 'div_zero',
        spoken: pickTemplate(['这个除不了呀，零不能当除数哦。', '零不能放在除号后面呀，这个除不了呢。', '除以零算不出来呀！'], v),
        emotion: 'curious',
        motion: 'think_tilt',
      })
    }
    if (evaluated.reason === 'overflow') {
      return makeToolResult({
        ok: false,
        tool: 'calc',
        reason: 'overflow',
        spoken: '这个数字太大啦，我的小脑袋装不下呀。',
        emotion: 'surprised',
        motion: 'think_tilt',
      })
    }
    return makeToolResult({
      ok: false,
      tool: 'calc',
      reason: 'syntax',
      spoken: '这个算式有点乱呀，我没法算出来呢。',
      emotion: 'curious',
      motion: 'think_tilt',
    })
  }

  const formatted = formatCalcResult(evaluated.value)
  const spokenNum = formatSpokenNumber(evaluated.value)
  const spoken = norm.prefixText
    ? `${norm.prefixText}，是${spokenNum}呀。`
    : pickTemplate([`算出来啦，是${spokenNum}！`, `等于${spokenNum}呀。`, `答案是${spokenNum}哦。`], v)

  return makeToolResult({
    ok: true,
    tool: 'calc',
    spoken,
    emotion: 'happy',
    motion: 'nod_agree',
    meta: { value: evaluated.value, formatted },
  })
}

/**
 * 判断无法执行的外部/实时请求类别。
 * @param {string} text
 * @returns {'weather' | 'news' | 'stock' | 'message' | 'system_control' | 'other'}
 */
function detectUnavailableCategory(text) {
  const s = String(text || '')
  if (/(天气|下雨|下雪|晴天|阴天|刮风|台风|气温|多少度|冷不冷|热不热|空气质量|pm2\.5|pm25|雾霾|带伞)/i.test(s)) {
    return 'weather'
  }
  if (/(新闻|头条|热搜|最近发生|今天发生|国际局势|赛事|比分|世界杯|比赛结果)/.test(s)) {
    return 'news'
  }
  if (/(股价|股票|大盘|a股|美股|基金|涨跌|汇率|金价|比特币|行情)/i.test(s)) {
    return 'stock'
  }
  if (/(发微信|发消息|发短信|发邮件|打电话|给.{1,6}发|发个信息)/.test(s)) {
    return 'message'
  }
  if (/(关机|重启电脑|打开微信|打开浏览器|打开软件|打开应用|删除文件|删掉文件|写文件|运行命令|调音量|调亮度|帮我下单|帮我买|点外卖|订票|查快递|导航)/.test(s)) {
    return 'system_control'
  }
  return 'other'
}

/**
 * 执行诚实「做不到」工具。
 * @param {string} [category]
 * @param {{ variantIndex?: number }} [opts]
 */
function runUnavailableTool(category = 'other', opts = {}) {
  const key = Object.hasOwn(UNAVAILABLE_TEMPLATES, category) ? category : 'other'
  const spoken = pickTemplate(UNAVAILABLE_TEMPLATES[key], opts.variantIndex)
  return makeToolResult({
    ok: false,
    tool: 'unavailable',
    reason: 'offline',
    spoken,
    emotion: 'relaxed',
    motion: 'none',
    meta: { category: key },
  })
}

/**
 * 清理并截断倒计时事项标签（≤ 30 字）。
 * @param {string} rawLabel
 * @returns {string}
 */
function sanitizeTimerLabel(rawLabel) {
  let label = String(rawLabel || '').trim()
  label = label
    .replace(/^(?:去|要去|记得|帮我|给我|让我|一下|赶紧|快去)+/, '')
    .replace(/[。！!？?，,；;~～]+$/g, '')
    .trim()
  if (label.length > MAX_TIMER_LABEL_CHARS) {
    label = label.slice(0, MAX_TIMER_LABEL_CHARS).trim()
  }
  return label
}

/**
 * 解析倒计时命令（set / list / cancel / 错误边界）。
 * @param {string} text
 * @param {Date | number} [nowInput]
 */
function parseTimerCommand(text, nowInput = Date.now()) {
  const s = String(text || '').trim()
  if (!s) return { op: 'none' }

  // 1. 取消
  if (/(取消|不用|别|不要).{0,6}(倒计时|计时|提醒|闹钟|叫我)|把.{0,6}(倒计时|计时|提醒|闹钟).{0,4}(关掉|取消|删掉)/.test(s)) {
    return { op: 'cancel' }
  }

  // 2. 查询剩余时间
  if (/(还有多久|剩多久|还剩多少时间|剩余时间|查一下倒计时|几个倒计时|有哪些倒计时|有哪些提醒|倒计时还剩|计时还剩)/.test(s)) {
    return { op: 'list' }
  }

  // 3. 解析时长与边界
  const parsed = parseDurationMs(s, nowInput)
  if (parsed.kind === 'recurring') return { op: 'error', reason: 'recurring' }
  if (parsed.kind === 'too_long') return { op: 'error', reason: 'too_long' }
  if (parsed.kind === 'too_short') return { op: 'error', reason: 'too_short' }
  if (parsed.kind !== 'duration') return { op: 'none' }

  // 提取事项标签
  let label = ''
  const afterVerb = s.match(/(?:提醒我|叫我|喊我|通知我|跟我说|告诉我)\s*(.+)$/)
  if (afterVerb && afterVerb[1]) {
    label = sanitizeTimerLabel(afterVerb[1])
  } else {
    // 处理「倒计时10分钟煮面」
    const afterTimer = s.match(/(?:倒计时|计时)(?:\s*[一二两三四五六七八九十百点\d个半刻小时分钟秒钟]+)\s*(.+)$/)
    if (afterTimer && afterTimer[1]) {
      const candidate = afterTimer[1].replace(/^(?:的|来|去|要)?/, '')
      if (!/^(了|呀|啊|呢|吧|哦|好不好|行不行|可以吗)$/.test(candidate)) {
        label = sanitizeTimerLabel(candidate)
      }
    }
  }

  return { op: 'set', durationMs: parsed.durationMs, label }
}

function formatTimerSetReply({ durationMs, label = '' }, opts = {}) {
  const dur = formatSpokenDuration(durationMs)
  const cleanLabel = sanitizeTimerLabel(label)
  const actionPart = cleanLabel ? `${dur}后我叫你${cleanLabel}` : `${dur}后我叫你`
  const spoken = pickTemplate(
    [
      `好，${actionPart}。关掉我就不记得了哦。`,
      `记好啦，${actionPart}。要是关掉应用，这个计时会失效哦。`,
      `嗯嗯，${actionPart}。记得别把我关掉呀，不然就不准啦。`,
    ],
    opts.variantIndex
  )
  return makeToolResult({
    ok: true,
    tool: 'timer',
    spoken,
    emotion: 'happy',
    motion: 'nod_agree',
    meta: { op: 'set', durationMs, label: cleanLabel },
  })
}

function formatTimerDueReply({ durationMs, label = '', delayedBySleep = false }) {
  const dur = formatSpokenDuration(durationMs)
  const cleanLabel = sanitizeTimerLabel(label)
  const core = cleanLabel ? `时间到啦，该${cleanLabel}喽！` : `${dur}到啦！`
  const spoken = delayedBySleep ? `刚才睡着了，晚了一点，${core}` : core
  return makeToolResult({
    ok: true,
    tool: 'timer',
    spoken,
    emotion: 'surprised',
    motion: 'greet_wave',
    meta: { op: 'due', durationMs, label: cleanLabel, delayedBySleep: Boolean(delayedBySleep) },
  })
}

function formatTimerListReply(timers = [], opts = {}) {
  const list = Array.isArray(timers) ? timers : []
  if (list.length === 0) {
    return makeToolResult({
      ok: true,
      tool: 'timer',
      spoken: pickTemplate(['现在没有在计时的倒计时呀。', '目前没定倒计时呢，需要我帮你记一个吗？'], opts.variantIndex),
      emotion: 'relaxed',
      motion: 'none',
      meta: { op: 'list', count: 0 },
    })
  }
  const parts = list.map((t) => {
    const rem = formatSpokenDuration(t.remainingMs)
    return t.label ? `${t.label}还剩${rem}` : `还剩${rem}`
  })
  const spoken = list.length === 1 ? `${parts[0]}哦。` : `现在有${list.length}个倒计时：${parts.join('，')}。`
  return makeToolResult({
    ok: true,
    tool: 'timer',
    spoken,
    emotion: 'happy',
    motion: 'nod_agree',
    meta: { op: 'list', count: list.length },
  })
}

function formatTimerCancelReply({ cancelledCount = 0 } = {}, opts = {}) {
  if (cancelledCount <= 0) {
    return makeToolResult({
      ok: true,
      tool: 'timer',
      spoken: pickTemplate(['现在没有正在跑的倒计时呀，不用取消啦。', '本来就没有定倒计时呢。'], opts.variantIndex),
      emotion: 'relaxed',
      motion: 'none',
      meta: { op: 'cancel', cancelledCount: 0 },
    })
  }
  return makeToolResult({
    ok: true,
    tool: 'timer',
    spoken:
      cancelledCount === 1
        ? pickTemplate(['好呀，这个倒计时我取消啦。', '嗯嗯，不叫你啦，已经取消喽。'], opts.variantIndex)
        : `好呀，${cancelledCount}个倒计时我都取消啦。`,
    emotion: 'relaxed',
    motion: 'nod_agree',
    meta: { op: 'cancel', cancelledCount },
  })
}

function formatTimerErrorReply(reason, opts = {}) {
  const map = {
    recurring: pickTemplate(
      ['重复提醒我暂时还不会呀，现在只支持两小时内的倒计时呢。', '每天重复这种我还没学会呢，先定个手机闹钟好不好？'],
      opts.variantIndex
    ),
    too_long: pickTemplate(
      ['这么久的我还记不住，先定个闹钟好不好？', '我目前只能帮你记两小时以内的倒计时呀，再久的容易忘呢。'],
      opts.variantIndex
    ),
    too_short: '最短要十秒以上的倒计时才可以定呀。',
    limit: '我同时最多只能记五个倒计时呀，先等一个到点或取消一个吧。',
    timeout: '我没记住，再说一次好不好？',
    invalid_label: '这个提醒内容不太合适呀，我们换个别的吧。',
    none: '你想让我多久之后叫你呀？告诉我时间就行啦。',
  }
  return makeToolResult({
    ok: false,
    tool: 'timer',
    reason: reason || 'unknown',
    spoken: map[reason] || map.timeout,
    emotion: reason === 'too_long' || reason === 'recurring' ? 'shy' : 'curious',
    motion: 'think_tilt',
  })
}

function buildClarifyReply(opts = {}) {
  return makeToolResult({
    ok: true,
    tool: 'clarify',
    spoken: pickTemplate(CLARIFY_TEMPLATES, opts.variantIndex),
    emotion: 'curious',
    motion: 'think_tilt',
  })
}

function buildRecallUnknownReply(opts = {}) {
  return makeToolResult({
    ok: true,
    tool: 'recall',
    reason: 'not_found',
    spoken: pickTemplate(RECALL_UNKNOWN_TEMPLATES, opts.variantIndex),
    emotion: 'shy',
    motion: 'think_tilt',
  })
}

module.exports = {
  MAX_CALC_EXPR_LEN,
  MAX_TIMER_LABEL_CHARS,
  FIXED_HOLIDAYS,
  runClockTool,
  normalizeCalcExpression,
  evaluateArithmetic,
  runCalcTool,
  detectUnavailableCategory,
  runUnavailableTool,
  sanitizeTimerLabel,
  parseTimerCommand,
  formatTimerSetReply,
  formatTimerDueReply,
  formatTimerListReply,
  formatTimerCancelReply,
  formatTimerErrorReply,
  buildClarifyReply,
  buildRecallUnknownReply,
}
