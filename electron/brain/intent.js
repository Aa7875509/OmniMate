const {
  detectUnavailableCategory,
  parseTimerCommand,
  runCalcTool,
  runClockTool,
} = require('./tools')

const ROUTER_ACTIONS = Object.freeze(['none', 'clock', 'calc', 'timer', 'unavailable', 'recall', 'clarify'])

const ROUTER_OUTPUT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    action: { enum: ROUTER_ACTIONS },
    arg: { type: 'string' },
  },
  required: ['action', 'arg'],
  additionalProperties: false,
})

const CONTINUATION_TAILS = ['那个', '然后', '就是', '因为', '还有', '如果']
const CONTINUATION_RE = /(?:那个|然后|就是|因为|还有|如果)[，,、….\s]*$/

// 倾诉、抱怨、常识提问、陪伴请求：一律不追问，也不误判为指令
const CHITCHAT_SHIELD_RE =
  /^(?:为什么|为啥|怎么会|怎么才能|凭什么|我觉得|我今天|我刚才|我刚才在|我昨天|我刚刚|刚才|好累|太累|烦死了|好烦|好难过|好开心|超开心|谢谢|晚安|早安|早上好|中午好|晚上好|你好|嗨|哈喽|在吗|陪我|抱抱|摸摸|讲个笑话|唱首歌|给我加个油|加油)/i

const COMPLAINT_OR_KNOWLEDGE_RE =
  /(?:烦死了|好烦|好累|能量条|好倒霉|难过|委屈|开心|担心|紧张|害怕|困了|饿了|为什么.+[？?]?$|是什么原因|怎么回事|讲个|笑话|童谣|故事|喜欢.*还是|觉得我应该)/

// 明显缺少对象的请求（AC-14）
const VAGUE_REQUEST_RE =
  /^(?:请|麻烦|你)?(?:帮我|给我|把)(?:弄一下|搞一下|处理一下|弄好|搞定|看下|看一下|查一下|改一下|做一下|拿一下|找一下)(?:那个|这个|那件事|那玩意|东西)?[吧呀呢啊。！!？?]*$|^(?:那个|这个)(?:怎么弄|帮我弄一下|帮我搞一下|帮我一下)[吧呀呢啊。！!？?]*$/

// 过去时态陈述（「我三点开了个会，烦死了」）
const PAST_TIME_STATEMENT_RE =
  /(?:我|刚才|刚刚|昨天|今天上午|今天下午|今天早上).{0,8}(?:[零〇一二两三四五六七八九十\d]{1,2}[:：点]).{0,8}(?:了|过|开会|开了个会|去|吃|睡|醒|到|出门|下班|上班)/

// 明确的时间/日期询问
const CLOCK_QUERY_RE =
  /(?:现在几点|几点了|几点啦|几点钟|现在什么时间|现在时间|报个时|告诉我时间|今天几号|今天星期几|今天周几|今天礼拜几|今天是什么日子|今天日期|明天几号|明天星期几|明天周几|明天礼拜几|后天几号|后天星期几|后天周几|昨天几号|昨天星期几|前天几号|今年是哪一年|今年哪一年|(?:离|距离|距).{1,12}(?:还有|剩|差)?(?:几天|多少天|多久)|(?:元旦|圣诞|国庆|劳动节|五一|儿童节|六一|教师节|植树节|情人节|跨年|春节|过年|除夕|元宵|端午|中秋|清明|重阳|七夕).{0,6}(?:几天|几号|哪天|什么时候|星期几|周几|还有多久)|(?:\d{1,2}|[一二三四五六七八九十]+)月(?:\d{1,2}|[一二三四五六七八九十]+)[日号].{0,6}(?:还有几天|星期几|周几|礼拜几|几天))/

// 明确算数表达式（含中文算式、折扣、百分比、简单应用题）
const CALC_EXPLICIT_RE =
  /(?:[零〇一二两三四五六七八九十百千万亿点\.．\d]+)\s*(?:块|元|块钱)?\s*打\s*(?:对折|半价|[零〇一二三四五六七八九点\.．\d]{1,4}\s*折?)|(?:[零〇一二两三四五六七八九十百千万亿点\.．\d\s()（）]+(?:加|减|乘|乘以|除以|除|加上|减去|\+|-|×|÷|\*|\/)[零〇一二两三四五六七八九十百千万亿点\.．\d\s()（）]+)|百分之[零〇一二两三四五六七八九十百点\.．\d]+|\d+[%％]|(?:[零〇一二两三四五六七八九十百千万点\d]+\s*[个颗块只本张支杯瓶袋件元][\u4e00-\u9fa5]{0,4}(?:吃掉?|拿走|用掉?|花掉?|送给?别人?|卖掉?|少掉?|去掉?|减掉?|再买|又买|加上?)\s*[零〇一二两三四五六七八九十百千万点\d]+)/

// 明确倒计时 / 提醒操作
const TIMER_VERB_RE = /(提醒我|叫我|喊我|通知我|倒计时|定时|设个闹钟|定个闹钟|闹钟|计时)/
const TIMER_QUERY_CANCEL_RE =
  /(?:还有多久|还剩多久|剩多久|还剩多少时间|剩余时间|查一下倒计时|有哪些倒计时|有哪些提醒|取消倒计时|取消提醒|取消计时|取消闹钟|不用叫我|别叫我|不要叫我|不用提醒我|别提醒我|不要提醒我|把倒计时关掉|把计时关掉|把提醒关掉)/

// 无法完成的实时/外部请求
const UNAVAILABLE_QUERY_RE =
  /(?:(?:外面|今天|明天|现在|这会儿|北京|上海|广州|深圳|当地)?.*(?:下雨了吗|下雪了吗|晴了吗|天气怎么样|天气如何|什么天气|天气好不好|天气预报|会下雨吗|会下雪吗|气温多少|多少度|冷不冷|热不热|空气质量|雾霾怎么样|要带伞吗|需要带伞吗))|(?:(?:今天|昨天|最近|最新|刚刚|有什么|播个|看下|查下|讲讲|说说).{0,6}(?:新闻|头条|热搜|大新闻|国际新闻|赛事|比分))|(?:(?:查|看|问|告诉我|帮我查|帮我看|今天|现在).{0,8}(?:股价|股票|大盘|a股|美股|基金|汇率|金价|比特币|行情))|(?:(?:帮我|给我|替我)?(?:发微信|发消息|发短信|发个?邮件|打电话|给.{1,6}发消息|关机|重启电脑|打开微信|打开浏览器|打开应用|打开软件|删除.{0,6}文件|删掉.{0,6}文件|写文件|运行命令|调音量|调亮度|点个?外卖|订机票|订酒店|查快递|帮我下单|帮我买|导航到))/i

// 回忆问询（严格只匹配问句，避免把「我今天吃了火锅」误判为回忆查询）
const RECALL_QUERY_RE =
  /(?:你?(?:还)?记得|你还记不记得|记不记得|之前我(?:跟你)?说过|上次我(?:跟你)?说|上周我.*(?:什么|啥|吗|来着)|前几天我.*(?:什么|啥|吗|来着)|那天我.*(?:什么|啥|吗|来着)|昨天我(?:跟你)?说.*(?:什么|啥|吗|来着)|前面我说的|刚才我说的|刚刚我说(?:了)?(?:什么|啥)|我开头说|我刚才吃(?:了|的)?(?:什么|啥)|我今天吃(?:了|的)?(?:什么|啥)|我跟你说过.*(?:什么|啥|吗|来着))/

// 疑似需要 LLM 路由的指令线索词
const ROUTER_HINT_RE = /(?:几点|几号|星期|多少天|多久|算一下|帮我算|等于|打折|提醒|叫我|闹钟|倒计时|天气|下雨|新闻|股价|股票|发消息|发微信|关机|打开|记得|上次|上周|那个)/

/**
 * 规则优先识别用户意图。
 * @param {string} rawText
 * @param {Date | number} [nowInput]
 * @returns {{ status: 'matched', action: string, parsed?: object } | { status: 'need_router', hint: string } | { status: 'chitchat' }}
 */
function classifyByRules(rawText, nowInput = Date.now()) {
  const text = String(rawText || '').trim()
  if (!text) return { status: 'chitchat' }
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput)

  // 1. 明显超长纯数字算式优先直接交 calc 拦截提示（AC-03）
  if (text.length > 100 && /[+\-*/×÷加减乘除=]/.test(text) && /\d/.test(text)) {
    return { status: 'matched', action: 'calc', parsed: { expr: text } }
  }

  // 2. 明确询问倒计时剩余 / 取消（优先于一般闲聊保护）
  if (TIMER_QUERY_CANCEL_RE.test(text)) {
    const cmd = parseTimerCommand(text, now)
    if (cmd.op === 'list' || cmd.op === 'cancel') {
      return { status: 'matched', action: 'timer', parsed: cmd }
    }
  }

  // 3. 明确设置倒计时/提醒（包含「叫我/提醒我/倒计时」+ 时间）
  if (TIMER_VERB_RE.test(text)) {
    const cmd = parseTimerCommand(text, now)
    if (cmd.op !== 'none') {
      return { status: 'matched', action: 'timer', parsed: cmd }
    }
    return { status: 'need_router', hint: 'timer' }
  }

  // 4. 明确时间/日期/节日天数询问
  if (CLOCK_QUERY_RE.test(text) && !PAST_TIME_STATEMENT_RE.test(text)) {
    return { status: 'matched', action: 'clock', parsed: { query: text } }
  }

  // 5. 明确无法完成的实时/外部查询（先拦截问句，避免把主人陈述「外面下雨了，我忘记带伞」误判为查询）
  if (UNAVAILABLE_QUERY_RE.test(text)) {
    return {
      status: 'matched',
      action: 'unavailable',
      parsed: { category: detectUnavailableCategory(text) },
    }
  }

  // 6. 明确算数表达式（跳过纯粹的过去叙述和抱怨）
  if (CALC_EXPLICIT_RE.test(text) && !/(跑了|走了|睡了|等了|加班|开会|写了)/.test(text)) {
    // 若像「三点开了个会」则忽略；若真正可归一化或包含「打X折/除以/乘以/加/减」则命中
    const probe = runCalcTool(text)
    if (probe.ok || probe.reason === 'div_zero' || probe.reason === 'too_long' || probe.reason === 'overflow') {
      return { status: 'matched', action: 'calc', parsed: { expr: text } }
    }
    if (/(乘以|除以|乘|除|打.+折|等于|百分之|[+*/×÷])/.test(text)) {
      return { status: 'matched', action: 'calc', parsed: { expr: text } }
    }
  }

  // 7. 回忆询问
  if (RECALL_QUERY_RE.test(text)) {
    return { status: 'matched', action: 'recall', parsed: { query: text } }
  }

  // 8. 明显缺少对象的请求 → 追问
  if (VAGUE_REQUEST_RE.test(text) && !COMPLAINT_OR_KNOWLEDGE_RE.test(text)) {
    return { status: 'matched', action: 'clarify', parsed: { query: text } }
  }

  // 9. 过去时态陈述、倾诉、抱怨、常识提问、主人主动描述天气 → 严格走闲聊，绝不进路由
  if (PAST_TIME_STATEMENT_RE.test(text) || COMPLAINT_OR_KNOWLEDGE_RE.test(text)) {
    return { status: 'chitchat' }
  }
  if (/^(?:外面|今天)?(?:下雨了|下雪了|出太阳了|刮风了|好冷|好热|降温了)/.test(text) && !/[吗？?]/.test(text)) {
    return { status: 'chitchat' }
  }
  if (CHITCHAT_SHIELD_RE.test(text) && !ROUTER_HINT_RE.test(text)) {
    return { status: 'chitchat' }
  }

  // 10. 若包含疑似指令线索词，才触发 LLM 路由；其余一律直走闲聊
  if (ROUTER_HINT_RE.test(text)) {
    return { status: 'need_router', hint: 'ambiguous' }
  }
  return { status: 'chitchat' }
}

/**
 * 构建独立上下文的 LLM 意图路由提示词。
 * @returns {string}
 */
function buildRouterPrompt() {
  return `你是桌面小女孩助手的意图路由器。只判断用户这句话需要哪个本地工具，只输出合法 JSON：{"action":"...","arg":"..."}。
action 只能取以下之一：
- clock：问现在几点、今天/明天星期几或几号、距某个公历日期/节日几天
- calc：算数、加减乘除、百分比、打折、简单数量计算
- timer：设定倒计时/提醒（如"10分钟后叫我"）、查询倒计时剩余、取消倒计时
- unavailable：查实时天气、新闻、股价行情、发消息、控制电脑/软件/文件
- recall：问"你记得我之前/上周/开头说过的什么吗"
- clarify：用户发起请求但明显缺少对象，不知道指什么（如"帮我弄一下那个"）
- none：闲聊、问候、抱怨、情绪倾诉、讲过去发生的事、常识提问（如"为什么天是蓝色的"）、陪伴请求

严格注意：
1. 倾诉、抱怨、常识提问、主人主动陈述天气（如"下雨了好烦"）、过去时态陈述（如"我三点开了个会"）一律判为 none，不要判为 clarify 或 timer。
2. 问号结尾的"外面下雨了吗"属于 unavailable。
3. arg 填原话里的核心短语（没有就填空字符串）。/no_think`
}

/**
 * 对 LLM 路由返回的 JSON 做严格二次校验（绝不盲信模型给出的日期或算式）。
 * @param {string | object} rawDecision
 * @param {string} originalText
 * @param {Date | number} [nowInput]
 * @param {{ lastTurnWasClarify?: boolean }} [opts]
 * @returns {{ action: string, parsed?: object }}
 */
function validateRouterDecision(rawDecision, originalText, nowInput = Date.now(), opts = {}) {
  let obj = rawDecision
  if (typeof rawDecision === 'string') {
    const cleaned = rawDecision.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    try {
      obj = JSON.parse(start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned)
    } catch {
      return { action: 'none' }
    }
  }
  if (!obj || typeof obj !== 'object') return { action: 'none' }
  const action = String(obj.action || '').trim()
  if (!ROUTER_ACTIONS.includes(action)) return { action: 'none' }
  const text = String(originalText || '').trim()
  const arg = typeof obj.arg === 'string' ? obj.arg.trim() : ''
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput)

  if (action === 'none') return { action: 'none' }

  if (action === 'clarify') {
    if (opts.lastTurnWasClarify) return { action: 'none' }
    if (COMPLAINT_OR_KNOWLEDGE_RE.test(text) || PAST_TIME_STATEMENT_RE.test(text)) {
      return { action: 'none' }
    }
    return { action: 'clarify', parsed: { query: text } }
  }

  if (action === 'clock') {
    if (PAST_TIME_STATEMENT_RE.test(text)) return { action: 'none' }
    // 日期差一律由代码重算，只传原始文本
    return { action: 'clock', parsed: { query: text } }
  }

  if (action === 'calc') {
    const candidate = arg || text
    const probe = runCalcTool(candidate)
    if (probe.ok || probe.reason === 'div_zero' || probe.reason === 'too_long' || probe.reason === 'overflow') {
      return { action: 'calc', parsed: { expr: candidate } }
    }
    const probeOrig = runCalcTool(text)
    if (probeOrig.ok || probeOrig.reason === 'div_zero' || probeOrig.reason === 'too_long' || probeOrig.reason === 'overflow') {
      return { action: 'calc', parsed: { expr: text } }
    }
    return { action: 'none' }
  }

  if (action === 'timer') {
    const cmd = parseTimerCommand(text, now)
    if (cmd.op !== 'none') return { action: 'timer', parsed: cmd }
    if (arg) {
      const cmdArg = parseTimerCommand(arg, now)
      if (cmdArg.op !== 'none') return { action: 'timer', parsed: cmdArg }
    }
    return { action: 'none' }
  }

  if (action === 'unavailable') {
    return { action: 'unavailable', parsed: { category: detectUnavailableCategory(text || arg) } }
  }

  if (action === 'recall') {
    return { action: 'recall', parsed: { query: text } }
  }

  return { action: 'none' }
}

/**
 * 提取查询中的中文关键词（用于本期基于会话历史与摘要的诚实回忆判断）。
 * @param {string} text
 * @returns {string[]}
 */
function extractRecallKeywords(text) {
  const cleaned = String(text || '')
    .replace(/(请问|你还记得|你记得|记不记得|记得|之前|上次|上周|前几天|那天|昨天|开头|前面|刚才|刚刚|我跟你|我跟你说过|说过|说的|问过|聊过|是什么|什么事|什么东西|什么呀|什么|吗|嘛|呢|呀|啊|哦|啦|我|你|的|了|吃|喝|买|做|玩|看)/g, ' ')
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim()
  if (!cleaned) return []
  return cleaned.split(/\s+/).filter((w) => w.length >= 2)
}

/**
 * 检查 recall 问询在当前会话历史与摘要中是否有真实依据。
 * 跨天/上周/前几天等远期无存储依据的提问一律返回 found: false。
 * @param {string} userText
 * @param {string[]} [historyTexts]
 * @param {string} [summaryText]
 * @returns {{ found: boolean }}
 */
function checkSessionRecall(userText, historyTexts = [], summaryText = '') {
  const q = String(userText || '').trim()
  if (!q) return { found: false }

  const corpus = [
    ...(Array.isArray(historyTexts) ? historyTexts : []),
    typeof summaryText === 'string' ? summaryText : '',
  ]
    .filter(Boolean)
    .join('\n')

  if (!corpus.trim()) return { found: false }

  // 明确询问跨天远期记忆且本期无长记忆库
  const asksDistantPast = /(上周|上个月|去年|前几天|前阵子|上回|那天)/.test(q)
  const keywords = extractRecallKeywords(q)

  if (asksDistantPast) {
    if (keywords.length === 0) return { found: false }
    const hit = keywords.some((kw) => corpus.includes(kw))
    return { found: hit }
  }

  if (keywords.length > 0) {
    const hit = keywords.some((kw) => corpus.includes(kw))
    if (hit) return { found: true }
  }

  // 会话内宽泛追问（如「我今天吃了什么」「我开头说了啥」）：若对应动词/概念出现过则放行给 LLM 作答
  const topicPairs = [
    { q: /吃(了|的)?什么|吃了啥/, c: /(吃|饭|面|火锅|蛋糕|草莓|零食|早饭|午饭|晚饭|烤肉|奶茶)/ },
    { q: /喝(了|的)?什么|喝了啥/, c: /(喝|水|茶|咖啡|奶茶|果汁|牛奶)/ },
    { q: /买(了|的)?什么|买了啥/, c: /(买|下单|键盘|衣服|蛋糕|书|花)/ },
    { q: /去(了|过)?哪|去哪儿/, c: /(去|公园|公司|超市|医院|店|电影院)/ },
    { q: /叫什么名字|我叫什么/, c: /(叫|名字)/ },
  ]
  for (const pair of topicPairs) {
    if (pair.q.test(q) && pair.c.test(corpus)) {
      return { found: true }
    }
  }

  // 其他无明确线索的远期回忆问询，宁可诚实说不记得
  if (/(记得|说过|聊过)/.test(q)) {
    return { found: false }
  }
  return { found: true }
}

/**
 * 判断语音识别结果是否以犹豫/连接尾词结尾（需要续听 0.8s）。
 * @param {string} text
 * @returns {boolean}
 */
function isIncompleteUtterance(text) {
  const s = String(text || '').trim()
  if (!s) return false
  return CONTINUATION_RE.test(s)
}

/**
 * 将续听的前后两段识别文本自然拼成一句。
 * @param {string} prev
 * @param {string} next
 * @returns {string}
 */
function mergeContinuationText(prev, next) {
  const a = String(prev || '').trim().replace(/[…，,、。.\s]+$/g, '')
  const b = String(next || '').trim()
  if (!a) return b
  if (!b) return a
  return `${a}，${b}`
}

module.exports = {
  ROUTER_ACTIONS,
  ROUTER_OUTPUT_SCHEMA,
  CONTINUATION_TAILS,
  classifyByRules,
  buildRouterPrompt,
  validateRouterDecision,
  checkSessionRecall,
  isIncompleteUtterance,
  mergeContinuationText,
}
