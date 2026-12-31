const test = require('node:test')
const assert = require('node:assert/strict')
const {
  formatSpokenTime,
  formatSpokenDate,
  formatSpokenWeekday,
  formatElapsedSince,
  buildTurnContextHeader,
  attachTurnContext,
  stripTurnContext,
} = require('./context')

test('口语化时间日期不使用冒号数字格式', () => {
  const d1 = new Date(2026, 11, 30, 17, 5, 0) // 2026-12-30 周三 17:05
  assert.equal(formatSpokenTime(d1), '下午五点零五分')
  assert.equal(formatSpokenDate(d1), '十二月三十日')
  assert.equal(formatSpokenWeekday(d1), '星期三')
  assert.equal(formatSpokenTime(d1).includes(':'), false)

  const d2 = new Date(2026, 11, 30, 12, 0, 0)
  assert.equal(formatSpokenTime(d2), '中午十二点整')

  const d3 = new Date(2026, 11, 30, 1, 30, 0)
  assert.equal(formatSpokenTime(d3), '凌晨一点半')
})

test('formatElapsedSince 仅在间隔 >= 30 分钟时返回', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0).getTime()
  assert.equal(formatElapsedSince(now - 29 * 60000, now), null)
  assert.equal(formatElapsedSince(now - 45 * 60000, now), '45 分钟')
  assert.equal(formatElapsedSince(now - 3 * 3600000, now), '3 小时')
  assert.equal(formatElapsedSince(now - 2 * 86400000, now), '2 天')
  assert.equal(formatElapsedSince(null, now), null)
})

test('buildTurnContextHeader、attachTurnContext 与 stripTurnContext 往返无损', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0).getTime()
  const header = buildTurnContextHeader({ now, lastMessageAt: now - 3 * 3600000 })
  assert.equal(header, '【现在】星期三下午五点零五分，十二月三十日｜距上次聊天：3 小时')
  assert.ok(header.length < 60)

  const wrapped = attachTurnContext('今天好累呀', { now, lastMessageAt: now - 3 * 3600000, ownerTitle: '爸爸' })
  assert.equal(wrapped, '【现在】星期三下午五点零五分，十二月三十日｜距上次聊天：3 小时\n【爸爸说】今天好累呀')
  assert.equal(stripTurnContext(wrapped), '今天好累呀')

  const wrappedWithRecall = attachTurnContext('明天吃什么', {
    now,
    ownerTitle: '妈妈',
    recallBlock: '妈妈喜欢吃草莓',
  })
  assert.equal(stripTurnContext(wrappedWithRecall), '明天吃什么')
  assert.equal(stripTurnContext('普通消息'), '普通消息')
})
