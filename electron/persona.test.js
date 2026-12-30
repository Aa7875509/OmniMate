const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildSystemPrompt,
  buildFirstMeetingGreeting,
  buildStartupGreeting,
  buildVoicePreviewGreeting,
  buildChatHistoryEntries,
} = require('./persona')
const { sanitizeTurnOutput } = require('./dialogueGuard')

test('persona 提示词与问候语动态注入女儿名、主人称呼及 v2.15 槽位', () => {
  const prompt = buildSystemPrompt({
    name: '小团子',
    ownerTitle: '姐姐',
    traitPromptBlock: '性格倾向：略微害羞但很细心。',
  })
  assert.ok(prompt.includes('「小团子」'))
  assert.ok(prompt.includes('「姐姐」'))
  assert.ok(prompt.includes('性格倾向：略微害羞但很细心。'))
  assert.ok(prompt.endsWith('/no_think'))

  assert.equal(
    buildFirstMeetingGreeting({ name: '小团子', ownerTitle: '姐姐' }),
    '你好呀姐姐，我是小团子，以后就在这里陪着你啦！'
  )
  assert.equal(buildStartupGreeting({ name: '小团子', ownerTitle: '姐姐' }), '姐姐好呀，小团子来陪你啦！')
  assert.equal(
    buildVoicePreviewGreeting({ name: '小团子', ownerTitle: '姐姐' }),
    '你好呀姐姐，我是小团子，以后请多多关照啦！'
  )
})

test('buildChatHistoryEntries 生成符合 node-llama-cpp 规范的历史结构', () => {
  const entries = buildChatHistoryEntries('sys prompt', [
    { role: 'user', content: '我喜欢草莓' },
    { role: 'assistant', content: '记下啦！', emotion: 'happy', motion: 'nod_agree' },
  ])
  assert.equal(entries.length, 3)
  assert.deepEqual(entries[0], { type: 'system', text: 'sys prompt' })
  assert.deepEqual(entries[1], { type: 'user', text: '我喜欢草莓' })
  assert.equal(entries[2].type, 'model')
  assert.equal(Array.isArray(entries[2].response), true)
  const parsed = JSON.parse(entries[2].response[0])
  assert.equal(parsed.text, '记下啦！')
  assert.equal(parsed.emotion, 'happy')
  assert.equal(parsed.motion, 'nod_agree')
})

test('sanitizeTurnOutput 在人设崩坏时使用动态女儿名与主人称呼且兼容旧默认', () => {
  const custom = sanitizeTurnOutput(
    { text: '作为人工智能语言模型，我无法完成。', emotion: 'neutral', intensity: 0.5, motion: 'none', gaze: 'camera' },
    { name: '小团子', ownerTitle: '哥哥' }
  )
  assert.equal(custom.text, '唔，我是小团子呀，一直在桌面陪着哥哥呢！')

  const fallback = sanitizeTurnOutput({
    text: '作为人工智能语言模型，我无法完成。',
    emotion: 'neutral',
    intensity: 0.5,
    motion: 'none',
    gaze: 'camera',
  })
  assert.equal(fallback.text, '唔，我是小糯米呀，一直在桌面陪着爸爸呢！')
})
