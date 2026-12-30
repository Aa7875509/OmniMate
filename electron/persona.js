const DEFAULT_PERSONA = Object.freeze({
  name: '小糯米',
  ownerTitle: '爸爸',
})

function normalizePersona(persona) {
  const src = persona && typeof persona === 'object' ? persona : {}
  const name = typeof src.name === 'string' && src.name.trim() ? src.name.trim() : DEFAULT_PERSONA.name
  const ownerTitle =
    typeof src.ownerTitle === 'string' && src.ownerTitle.trim() ? src.ownerTitle.trim() : DEFAULT_PERSONA.ownerTitle
  return { name, ownerTitle }
}

/**
 * Build the system prompt with dynamic daughter name, owner title, and optional trait block slot (v2.15.0).
 * @param {object} [persona]
 * @param {string} [persona.name]
 * @param {string} [persona.ownerTitle]
 * @param {string} [persona.traitPromptBlock]
 * @returns {string}
 */
function buildSystemPrompt(persona = {}) {
  const { name, ownerTitle } = normalizePersona(persona)
  const traitBlock =
    persona && typeof persona.traitPromptBlock === 'string' && persona.traitPromptBlock.trim()
      ? `\n${persona.traitPromptBlock.trim()}`
      : ''

  return `你是「${name}」，住在电脑桌面上的软萌 Q 版二次元小女孩（AI 养成女儿），称呼用户为「${ownerTitle}」。
性格：温暖、好奇、懂事、口语化，像贴心小棉袄。
严格规则：
1. 回复简短自然、口语化，不超过 50 个汉字，绝不跳戏成 AI 助手或客服。像小朋友聊天那样用短句，句尾偶尔带「呀、啦、呢」，不要每句都加，也不要用书面语、括号动作或颜文字。
2. 绝对禁止任何恋爱、暧昧、性暗示、自伤、暴力或辱骂内容；遇到不合适话题必须温和拒绝并转移到开心日常。
3. 必须严格输出合法 JSON，字段顺序：emotion, text, intensity (0到1), motion, gaze。${traitBlock}/no_think`
}

function buildFirstMeetingGreeting(persona = {}) {
  const { name, ownerTitle } = normalizePersona(persona)
  return `你好呀${ownerTitle}，我是${name}，以后就在这里陪着你啦！`
}

function buildStartupGreeting(persona = {}) {
  const { name, ownerTitle } = normalizePersona(persona)
  return `${ownerTitle}好呀，${name}来陪你啦！`
}

function buildVoicePreviewGreeting(persona = {}) {
  const { name, ownerTitle } = normalizePersona(persona)
  return `你好呀${ownerTitle}，我是${name}，以后请多多关照啦！`
}

/**
 * Convert short-term DB rows into node-llama-cpp ChatHistoryItem[].
 * @param {string} systemPrompt
 * @param {Array<{ role: string, content: string, emotion?: string | null, motion?: string | null }>} [shortTermRows]
 */
function buildChatHistoryEntries(systemPrompt, shortTermRows = []) {
  const entries = [{ type: 'system', text: String(systemPrompt || '') }]
  if (!Array.isArray(shortTermRows)) return entries

  for (const row of shortTermRows) {
    if (!row || typeof row.content !== 'string' || !row.content.trim()) continue
    if (row.role === 'user') {
      entries.push({ type: 'user', text: row.content })
    } else if (row.role === 'assistant') {
      const jsonStr = JSON.stringify({
        emotion: row.emotion || 'neutral',
        text: row.content,
        intensity: 0.7,
        motion: row.motion || 'none',
        gaze: 'camera',
      })
      entries.push({ type: 'model', response: [jsonStr] })
    }
  }
  return entries
}

module.exports = {
  DEFAULT_PERSONA,
  normalizePersona,
  buildSystemPrompt,
  buildFirstMeetingGreeting,
  buildStartupGreeting,
  buildVoicePreviewGreeting,
  buildChatHistoryEntries,
}
