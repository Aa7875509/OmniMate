const { integerToChinese } = require('./numbers')

const WEEKDAY_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const CONTEXT_PREFIX_RE = /^【现在】[^\n]*\n(?:【回忆】[\s\S]*?\n)?【[^】\n]{1,20}说】/

/**
 * @param {Date | number} [nowInput]
 * @returns {Date}
 */
function toDate(nowInput) {
  if (nowInput instanceof Date) return nowInput
  if (typeof nowInput === 'number' && Number.isFinite(nowInput)) return new Date(nowInput)
  return new Date()
}

/**
 * 将小时转成自然中文时段词。
 * @param {number} hour
 * @returns {string}
 */
function getPeriodLabel(hour) {
  if (hour < 5) return '凌晨'
  if (hour < 8) return '早上'
  if (hour < 11) return '上午'
  if (hour < 13) return '中午'
  if (hour < 18) return '下午'
  if (hour < 23) return '晚上'
  return '夜里'
}

/**
 * 口语化时间（绝不输出 17:05 这类冒号数字格式）。
 * @param {Date | number} nowInput
 * @returns {string}
 */
function formatSpokenTime(nowInput) {
  const d = toDate(nowInput)
  const h = d.getHours()
  const m = d.getMinutes()
  const period = getPeriodLabel(h)
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h
  const hourCn = hour12 === 2 ? '两' : integerToChinese(hour12)

  if (m === 0) return `${period}${hourCn}点整`
  if (m === 30) return `${period}${hourCn}点半`
  if (m < 10) return `${period}${hourCn}点零${integerToChinese(m)}分`
  return `${period}${hourCn}点${integerToChinese(m)}分`
}

/**
 * 口语化日期，如「十二月三十日」。
 * @param {Date | number} nowInput
 * @returns {string}
 */
function formatSpokenDate(nowInput) {
  const d = toDate(nowInput)
  const month = d.getMonth() + 1
  const day = d.getDate()
  return `${integerToChinese(month)}月${integerToChinese(day)}日`
}

/**
 * 口语化星期，如「星期三」。
 * @param {Date | number} nowInput
 * @returns {string}
 */
function formatSpokenWeekday(nowInput) {
  const d = toDate(nowInput)
  return WEEKDAY_CN[d.getDay()]
}

/**
 * 计算距上次聊天的口语时长；间隔不足 30 分钟时返回 null。
 * @param {number | null | undefined} lastTimestampMs
 * @param {Date | number} [nowInput]
 * @returns {string | null}
 */
function formatElapsedSince(lastTimestampMs, nowInput = Date.now()) {
  const last = Number(lastTimestampMs)
  const now = toDate(nowInput).getTime()
  if (!Number.isFinite(last) || last <= 0 || last > now) return null
  const diffMin = Math.floor((now - last) / 60000)
  if (diffMin < 30) return null
  if (diffMin < 60) return `${diffMin} 分钟`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours} 小时`
  const diffDays = Math.floor(diffHours / 24)
  return `${diffDays} 天`
}

/**
 * 构建每轮前置的处境头（控制在 60 token 内）。
 * @param {object} [opts]
 * @param {Date | number} [opts.now]
 * @param {number | null} [opts.lastMessageAt]
 * @returns {string}
 */
function buildTurnContextHeader({ now = Date.now(), lastMessageAt = null } = {}) {
  const d = toDate(now)
  const base = `【现在】${formatSpokenWeekday(d)}${formatSpokenTime(d)}，${formatSpokenDate(d)}`
  const elapsed = formatElapsedSince(lastMessageAt, d)
  return elapsed ? `${base}｜距上次聊天：${elapsed}` : base
}

/**
 * 将处境头（及预留给 v2.14.0 的回忆块）拼到用户话语前。
 * @param {string} userText
 * @param {object} [opts]
 * @param {Date | number} [opts.now]
 * @param {number | null} [opts.lastMessageAt]
 * @param {string} [opts.ownerTitle]
 * @param {string | null} [opts.recallBlock]
 * @returns {string}
 */
function attachTurnContext(userText, { now = Date.now(), lastMessageAt = null, ownerTitle = '爸爸', recallBlock = null } = {}) {
  const cleanTitle = typeof ownerTitle === 'string' && ownerTitle.trim() ? ownerTitle.trim().slice(0, 12) : '爸爸'
  const header = buildTurnContextHeader({ now, lastMessageAt })
  const recallLine =
    typeof recallBlock === 'string' && recallBlock.trim()
      ? `\n【回忆】${recallBlock.replace(/\n+/g, ' ').trim()}`
      : ''
  return `${header}${recallLine}\n【${cleanTitle}说】${String(userText || '')}`
}

/**
 * 从带有【现在】…【XX说】前缀的消息中稳定还原原始用户话语。
 * @param {string} text
 * @returns {string}
 */
function stripTurnContext(text) {
  const src = String(text || '')
  return CONTEXT_PREFIX_RE.test(src) ? src.replace(CONTEXT_PREFIX_RE, '') : src
}

module.exports = {
  WEEKDAY_CN,
  formatSpokenTime,
  formatSpokenDate,
  formatSpokenWeekday,
  formatElapsedSince,
  buildTurnContextHeader,
  attachTurnContext,
  stripTurnContext,
}
