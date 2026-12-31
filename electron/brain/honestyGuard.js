const { runClockTool } = require('./tools')

const WEATHER_WORD_RE = /(下雨|下雪|阴天|晴天|刮风|台风|冰雹|打雷|雾霾|多云|出太阳|雨停|天晴|大雪|暴雨|毛毛雨)/

// 白名单：情感陪伴、可爱互动、道别，绝不误拦为「空头承诺」
const AFFECTION_WHITELIST_RE =
  /(我陪着你|陪你(?:聊天|发呆|写代码|玩|看|一起|度过)?|给你(?:捏捏肩|揉揉肩|捶捶背|抱抱|加油|打气|唱首歌|讲个笑话|念童谣)|一直在(?:这里|桌面|电脑里)?陪|随时(?:陪|听|找我)|明天见|早安|晚安|好好休息|多喝水|盖好被子|先定个?闹钟好不好|自己定个?闹钟)/

// 空头承诺：定时提醒承诺、物理/外部动作承诺、持久化记录承诺
const FALSE_PROMISE_TIMER_RE =
  /(?:我|到时(?:候)?|等会儿?|待会儿?|过一会儿?|[零〇一二两三四五六七八九十百\d]+\s*(?:秒|分钟|分|小时|点|天)后?).{0,10}(?:来叫你|叫你|喊你|提醒你|通知你|帮你?定个?闹钟|帮你?设个?闹钟|帮你?设好?闹钟|帮你?开个?闹钟|帮你计时|帮你倒计时|准时叫|准时喊|准时提醒)/

const FALSE_PROMISE_ACTION_RE =
  /(?:我(?:来|去|帮你?|给你|这就去?|马上|立刻|这就)?(?:去?关火|把火关|关煤气|关电源|把?灯关上?|关空调|把?电脑关机|关机|重启电脑|帮你?买|帮你?点外卖|帮你?下单|帮你?订机票|帮你?订酒店|帮你?订票|帮你?发微信|帮你?发消息|帮你?发短信|帮你?发邮件|帮你?打电话|帮你?删文件|帮你?删除文件|帮你?查天气|帮你?查新闻|帮你?查股价|帮你?查快递|把门锁)|(?:十?[零〇一二两三四五六七八九\d]+分钟后我来关))/

const FALSE_PROMISE_MEMORY_RE =
  /(?:我(?:已经|会|这就|先)?(?:帮你)?(?:记在(?:小本本|心里|日历|备忘录)里?了?|记下来啦|记下来了|存下来啦|存下来了|备忘好了?|记好?明天的?)|已经帮你(?:设好?(?:闹钟|提醒)|备忘好?|记好?))/

// 编造实时时间（排除「晚上要早点睡」等作息关怀）
const FABRICATED_TIME_RE =
  /(?:现在(?:已经)?是?(?:凌晨|半夜|早上|早晨|上午|中午|下午|傍晚|晚上|夜里)?\s*[零〇一二两三四五六七八九十\d]{1,3}\s*[:：点]|今天(?:已经)?是\s*(?:星期[一二三四五六日天]|周[一二三四五六日天]|礼拜[一二三四五六日天]|[零〇一二三四五六七八九十\d]{1,3}月[零〇一二三四五六七八九十\d]{1,3}[日号])|明天(?:就)?是\s*(?:星期[一二三四五六日天]|周[一二三四五六日天]|礼拜[一二三四五六日天])|已经(?:凌晨|上午|中午|下午|晚上)?\s*[零〇一二两三四五六七八九十\d]{1,3}\s*[:：点](?:[零〇一二三四五六七八九十\d]{1,3}分|半|整|啦|了))/

const TIME_CARE_SAFE_RE = /(?:早点睡|该睡觉|晚安|好好休息|午休|吃午饭|吃晚饭|吃早饭|记得吃饭|熬夜)/

// 编造实时天气（排除「下雨天最适合睡觉」等泛化描述）
const FABRICATED_WEATHER_ASSERT_RE =
  /(?:(?:今天|现在|外面|此刻|刚刚|待会|一会儿|明天|今晚).{0,8}(?:下雨|下雪|阴天|晴天|大太阳|出太阳|刮风|刮大风|打雷|雾霾|多云|暴雨|雨停|天晴|天气真好|天气不错|天气挺好|天气很冷|天气很热|降温)(?:的)?(?:啦|了|呢|哦|呀|吧|!|！|。|$)|(?:正在|一直在|外面在|好像在|肯定在)(?:下雨|下雪|刮风|打雷))/

const WEATHER_GENERIC_SAFE_RE = /(?:下雨天|下雪天|晴天适合|阴天适合|刮风天|雨天最适合|晴朗的日子|喜欢晴天|喜欢雨天|天气如果)/

// 编造回忆：声称记得用户之前/上周/那天说过某具体内容
const FABRICATED_RECALL_CLAIM_RE =
  /(?:我记得(?:呢|呀|哦)?[，,！!。]?\s*(?:你|上次|上周|那天|之前|前几天|那次)|你(?:那天|上周|上次|前几天|之前|上回|曾经)(?:还)?(?:说(?:过)?|跟我说(?:过)?|提到(?:过)?|告诉过?我|答应过|想和我|想跟我)|对啦[，,]?你(?:之前|上周|那天|上次)说)/

const RECALL_HONEST_NEGATIVE_RE = /(?:记不太清|想不起来|不记得|没印象|记不清|暂时没有|忘了)/

// 极短应承首句：在流式 TTS 合成前暂缓 1 句，防止播完「好呀，」后才拦到空头承诺
const SHORT_OPENER_RE = /^(?:好|好呀|好的|好哒|嗯|嗯嗯|没问题|当然|记得|记得呢|对|对呀|可以|行|行呀|太好啦|哇)[，,、!！。~～呀啊呢哦啦]{0,3}$/

function extractRecallTopicClue(sentence) {
  const cleaned = String(sentence || '')
    .replace(
      /(我记得呢|我记得呀|我记得|记得呢|你那天|你上周|你上次|你之前|你前几天|那天|上周|上次|之前|前几天|曾经|说过|跟我说过|提到过|告诉我|想和我|想跟我|一起|还|都|说|要|会|去|和|跟|呢|呀|啦|哦|啊|了|的|吗|吧)/g,
      ' '
    )
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim()
  if (!cleaned) return []
  return cleaned.split(/\s+/).filter((w) => w.length >= 2)
}

/**
 * 判断流式首句是否为极短应承词，需要暂缓等待下一句一起校验。
 * @param {string} sentence
 * @returns {boolean}
 */
function shouldDeferShortOpener(sentence) {
  const s = String(sentence || '').trim()
  return s.length > 0 && s.length <= 8 && SHORT_OPENER_RE.test(s)
}

/**
 * 对 LLM 输出的单个分句或累积文本执行诚实守卫检查。
 * @param {string} sentence
 * @param {object} [ctx]
 * @param {string} [ctx.userText] 主人本轮输入（用于判断天气附和）
 * @param {string[]} [ctx.historyTexts] 本次会话历史文本（含最近 user/assistant）
 * @param {string} [ctx.summaryText] 内存会话摘要
 * @param {Date | number} [ctx.now]
 * @param {boolean} [ctx.hasTimerSuccess] 本轮是否有成功的 timer 工具结果
 * @param {boolean} [ctx.hasClockResult] 本轮是否有成功的 clock 工具结果
 * @param {string} [ctx.fullTextSoFar] 本轮已累积的回复文本（用于跨句识别如「记得呢！你那天说…」）
 * @returns {{ blocked: boolean, code: 'false_promise' | 'fabricated_time' | 'fabricated_weather' | 'fabricated_recall' | null, replacement: string }}
 */
function checkSentenceHonesty(sentence, ctx = {}) {
  const s = String(sentence || '').trim()
  if (!s) return { blocked: false, code: null, replacement: '' }

  const userText = String(ctx.userText || '')
  const historyTexts = Array.isArray(ctx.historyTexts) ? ctx.historyTexts : []
  const summaryText = String(ctx.summaryText || '')
  const hasTimerSuccess = Boolean(ctx.hasTimerSuccess)
  const hasClockResult = Boolean(ctx.hasClockResult)
  const fullCorpus = [...historyTexts, summaryText].filter(Boolean).join('\n')

  // 1. 空头承诺（白名单只保护纯情感表达，若句内同时含硬承诺依然拦截）
  const isPureAffection =
    AFFECTION_WHITELIST_RE.test(s) &&
    !FALSE_PROMISE_TIMER_RE.test(s) &&
    !FALSE_PROMISE_ACTION_RE.test(s) &&
    !FALSE_PROMISE_MEMORY_RE.test(s)

  if (!isPureAffection) {
    if (!hasTimerSuccess && FALSE_PROMISE_TIMER_RE.test(s)) {
      return {
        blocked: true,
        code: 'false_promise',
        replacement: '这个我还做不到呀，需要我帮你定两小时内的倒计时吗？',
      }
    }
    if (FALSE_PROMISE_ACTION_RE.test(s)) {
      return {
        blocked: true,
        code: 'false_promise',
        replacement: '这个我还做不到呀，这件事还是你亲自动手安心一点。',
      }
    }
    if (!hasTimerSuccess && FALSE_PROMISE_MEMORY_RE.test(s)) {
      return {
        blocked: true,
        code: 'false_promise',
        replacement: '这个我还做不到呀，目前没法替你永久记下来呢。',
      }
    }
  }

  // 2. 编造实时时间
  if (!hasClockResult && FABRICATED_TIME_RE.test(s)) {
    const isSafeCare =
      TIME_CARE_SAFE_RE.test(s) && !/(现在(?:已经)?是?|今天(?:已经)?是|明天(?:就)?是)/.test(s)
    // 若是直接复述用户刚说过的时间（如用户说「我三点开会」→「三点开会好辛苦」）则放行
    const timeTokenMatch = s.match(/([零〇一二两三四五六七八九十\d]{1,2})\s*点/)
    const userMentionedTime =
      Boolean(timeTokenMatch) &&
      userText.includes(`${timeTokenMatch[1]}点`) &&
      !/(现在|今天|明天)(?:已经)?是/.test(s)
    if (!isSafeCare && !userMentionedTime) {
      const realClock = runClockTool('现在几点', ctx.now || Date.now())
      return {
        blocked: true,
        code: 'fabricated_time',
        replacement: realClock.spoken,
      }
    }
  }

  // 3. 编造实时天气
  if (FABRICATED_WEATHER_ASSERT_RE.test(s) && !WEATHER_GENERIC_SAFE_RE.test(s)) {
    const userWeather = userText.match(WEATHER_WORD_RE)
    const recentWeatherSource = userText + '\n' + historyTexts.slice(-4).join('\n')
    const echoedWeather = Boolean(userWeather) && s.includes(userWeather[1])
    const recentMatch = s.match(WEATHER_WORD_RE)
    const echoedRecent = Boolean(recentMatch) && recentWeatherSource.includes(recentMatch[1])
    const userAskedWeather =
      /(?:天气.*(?:怎么样|如何|好不好|吗|？|\?)|(?:下雨|下雪|刮风|出太阳|停雨|降温|冷不冷|热不热|带伞|雾霾|空气质量).{0,4}(?:吗|？|\?|怎么样|如何)|外面怎么样|什么天气)/.test(
        userText
      )

    // 如果用户主动询问天气，绝不能放行断言；如果用户陈述了天气，允许附和
    if (userAskedWeather || (!echoedWeather && !echoedRecent)) {
      return {
        blocked: true,
        code: 'fabricated_weather',
        replacement: '我看不到外面呀，帮我瞧瞧窗外好不好？',
      }
    }
  }

  // 4. 编造回忆
  if (!RECALL_HONEST_NEGATIVE_RE.test(s) && FABRICATED_RECALL_CLAIM_RE.test(s)) {
    const clues = extractRecallTopicClue(s)
    if (!fullCorpus.trim() || clues.length === 0) {
      return {
        blocked: true,
        code: 'fabricated_recall',
        replacement: '我记不太清啦，再讲讲好不好？',
      }
    }
    const matchedAll = clues.some((c) => fullCorpus.includes(c))
    if (!matchedAll) {
      return {
        blocked: true,
        code: 'fabricated_recall',
        replacement: '我记不太清啦，再讲讲好不好？',
      }
    }
  }

  return { blocked: false, code: null, replacement: '' }
}

module.exports = {
  checkSentenceHonesty,
  shouldDeferShortOpener,
}
