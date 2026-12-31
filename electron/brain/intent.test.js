const test = require('node:test')
const assert = require('node:assert/strict')
const {
  classifyByRules,
  validateRouterDecision,
  checkSessionRecall,
  isIncompleteUtterance,
  mergeContinuationText,
} = require('./intent')

test('classifyByRules 正确分流工具意图且保护倾诉/抱怨/常识/过去叙述', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0)

  assert.equal(classifyByRules('现在几点了', now).action, 'clock')
  assert.equal(classifyByRules('明天星期几', now).action, 'clock')
  assert.equal(classifyByRules('离元旦还有几天', now).action, 'clock')
  assert.equal(classifyByRules('三十七乘四十八', now).action, 'calc')
  assert.equal(classifyByRules('328打八五折', now).action, 'calc')
  assert.equal(classifyByRules('一百除以零', now).action, 'calc')
  assert.equal(classifyByRules('十分钟后叫我关火', now).action, 'timer')
  assert.equal(classifyByRules('还有多久', now).action, 'timer')
  assert.equal(classifyByRules('不用叫我了', now).action, 'timer')
  assert.equal(classifyByRules('明天早上八点叫我', now).action, 'timer')
  assert.equal(classifyByRules('外面今天下雨了吗', now).action, 'unavailable')
  assert.equal(classifyByRules('今天有什么新闻', now).action, 'unavailable')
  assert.equal(classifyByRules('记得我上周说的事吗', now).action, 'recall')
  assert.equal(classifyByRules('帮我弄一下那个', now).action, 'clarify')

  // 绝不能误判或触发追问的日常句（AC-15）
  assert.equal(classifyByRules('我三点开了个会，烦死了', now).status, 'chitchat')
  assert.equal(classifyByRules('为什么天是蓝色的', now).status, 'chitchat')
  assert.equal(classifyByRules('外面下雨了，我忘记带伞啦', now).status, 'chitchat')
  assert.equal(classifyByRules('我今天坚持跑了三公里，厉害吧', now).status, 'chitchat')
  assert.equal(classifyByRules('我今天吃了火锅', now).status, 'chitchat')
  assert.equal(classifyByRules('我今天吃了什么', now).action, 'recall')
  assert.equal(classifyByRules('今天上班好累呀', now).status, 'chitchat')
  assert.equal(classifyByRules('给我加个油吧', now).status, 'chitchat')
})

test('validateRouterDecision 严格重验模型输出并限制单次追问', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0)

  assert.deepEqual(validateRouterDecision('{"action":"none","arg":""}', '你好呀', now), { action: 'none' })
  assert.equal(
    validateRouterDecision({ action: 'clarify', arg: '' }, '帮我弄一下那个', now, { lastTurnWasClarify: true }).action,
    'none'
  )
  assert.equal(
    validateRouterDecision({ action: 'clarify', arg: '' }, '为什么天是蓝色的', now).action,
    'none'
  )
  assert.equal(
    validateRouterDecision({ action: 'calc', arg: 'rm -rf /' }, '帮我算一下运气', now).action,
    'none'
  )
  assert.equal(
    validateRouterDecision({ action: 'calc', arg: '328*0.85' }, '三百二十八打折', now).action,
    'calc'
  )
  assert.equal(
    validateRouterDecision({ action: 'clock', arg: '2025-99-99' }, '离元旦几天', now).parsed.query,
    '离元旦几天'
  )
  assert.equal(validateRouterDecision('invalid json', '你好', now).action, 'none')
})

test('checkSessionRecall 与续听拼接符合 AC-12/AC-13/AC-16', () => {
  assert.equal(checkSessionRecall('记得我上周说的事吗', [], '').found, false)
  assert.equal(checkSessionRecall('我今天吃了什么', ['我今天吃了火锅'], '').found, true)
  assert.equal(checkSessionRecall('我今天吃了什么', [], '主人今天中午吃了火锅。').found, true)
  assert.equal(checkSessionRecall('记得我上周说想买什么吗', ['我今天吃了火锅'], '').found, false)

  assert.equal(isIncompleteUtterance('我想问一下那个'), true)
  assert.equal(isIncompleteUtterance('我想问一下那个…'), true)
  assert.equal(isIncompleteUtterance('明天星期几'), false)
  assert.equal(mergeContinuationText('我想问一下那个…', '明天星期几'), '我想问一下那个，明天星期几')
})
