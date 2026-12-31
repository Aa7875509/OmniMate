const test = require('node:test')
const assert = require('node:assert/strict')
const { STAGE_EXPRESSIONS, ALLOWED_MOTIONS } = require('../dialogueGuard')
const {
  runClockTool,
  evaluateArithmetic,
  runCalcTool,
  detectUnavailableCategory,
  runUnavailableTool,
  parseTimerCommand,
  formatTimerSetReply,
  formatTimerDueReply,
  formatTimerListReply,
  formatTimerCancelReply,
  formatTimerErrorReply,
  buildClarifyReply,
  buildRecallUnknownReply,
} = require('./tools')

function assertValidProtocol(res) {
  assert.ok(STAGE_EXPRESSIONS.includes(res.emotion), `非法情绪: ${res.emotion}`)
  assert.ok(ALLOWED_MOTIONS.includes(res.motion), `非法动作: ${res.motion}`)
  assert.equal(typeof res.spoken, 'string')
  assert.ok(res.spoken.length > 0)
}

test('runClockTool 准确计算时间、星期、公历节日天数且诚实拒绝农历', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0) // 2026-12-30 周三 17:05
  const rTime = runClockTool('现在几点了', now, { variantIndex: 0 })
  assert.equal(rTime.ok, true)
  assert.match(rTime.spoken, /下午五点零五分/)
  assertValidProtocol(rTime)

  const rTomorrow = runClockTool('明天星期几', now, { variantIndex: 0 })
  assert.equal(rTomorrow.ok, true)
  assert.match(rTomorrow.spoken, /星期四/)

  const rNewYear = runClockTool('离元旦还有几天', now, { variantIndex: 0 })
  assert.equal(rNewYear.ok, true)
  assert.equal(rNewYear.meta.days, 2)
  assert.match(rNewYear.spoken, /后天|两天/)

  const rLunar = runClockTool('今年春节是哪天', now, { variantIndex: 0 })
  assert.equal(rLunar.ok, false)
  assert.equal(rLunar.reason, 'lunar_unsupported')
  assert.match(rLunar.spoken, /农历/)
  assertValidProtocol(rLunar)
})

test('runCalcTool 与手写解析器准确计算、禁 eval 且处理除零与超长算式', () => {
  assert.equal(runCalcTool('三十七乘四十八').meta.formatted, '1776')
  assert.equal(runCalcTool('328 打八五折').meta.formatted, '278.8')
  assert.equal(runCalcTool('三百二十八块打八五折').meta.formatted, '278.8')
  assert.equal(runCalcTool('(12+8)*3/4').meta.formatted, '15')
  assert.equal(runCalcTool('五个苹果吃两个还剩几个').meta.formatted, '3')
  assert.equal(runCalcTool('200的百分之二十').meta.formatted, '40')

  const divZero = runCalcTool('一百除以零', { variantIndex: 0 })
  assert.equal(divZero.ok, false)
  assert.equal(divZero.reason, 'div_zero')
  assert.match(divZero.spoken, /除不了/)
  assertValidProtocol(divZero)

  const tooLong = runCalcTool('1+'.repeat(60) + '1', { variantIndex: 0 })
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.reason, 'too_long')
  assert.match(tooLong.spoken, /太长/)
  assertValidProtocol(tooLong)

  // 安全防注入：拒绝任意 JS 表达式
  assert.equal(evaluateArithmetic('process.exit(1)').ok, false)
  assert.equal(runCalcTool('constructor.constructor("return 1")()').ok, false)
})

test('runUnavailableTool 覆盖天气/新闻/股价/发消息/操作电脑', () => {
  assert.equal(detectUnavailableCategory('外面今天下雨了吗'), 'weather')
  assert.equal(detectUnavailableCategory('今天有什么新闻'), 'news')
  assert.equal(detectUnavailableCategory('帮我看看股价'), 'stock')
  assert.equal(detectUnavailableCategory('帮我发微信给妈妈'), 'message')
  assert.equal(detectUnavailableCategory('帮我关机'), 'system_control')

  for (const cat of ['weather', 'news', 'stock', 'message', 'system_control', 'other']) {
    const res = runUnavailableTool(cat, { variantIndex: 0 })
    assert.equal(res.ok, false)
    assert.equal(res.tool, 'unavailable')
    assertValidProtocol(res)
  }
})

test('倒计时解析与话术含关掉失效说明及睡醒提示', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0)
  assert.deepEqual(parseTimerCommand('十分钟后叫我关火', now), {
    op: 'set',
    durationMs: 600000,
    label: '关火',
  })
  assert.deepEqual(parseTimerCommand('还有多久', now), { op: 'list' })
  assert.deepEqual(parseTimerCommand('不用叫我了', now), { op: 'cancel' })
  assert.deepEqual(parseTimerCommand('明天早上八点叫我', now), { op: 'error', reason: 'too_long' })
  assert.deepEqual(parseTimerCommand('每天提醒我吃药', now), { op: 'error', reason: 'recurring' })

  const setReply = formatTimerSetReply({ durationMs: 600000, label: '关火' }, { variantIndex: 0 })
  assert.match(setReply.spoken, /关火/)
  assert.match(setReply.spoken, /关掉/)
  assertValidProtocol(setReply)

  const dueSleep = formatTimerDueReply({ durationMs: 600000, label: '关火', delayedBySleep: true })
  assert.match(dueSleep.spoken, /刚才睡着了，晚了一点/)
  assert.match(dueSleep.spoken, /关火/)

  const dueEmpty = formatTimerDueReply({ durationMs: 600000, label: '' })
  assert.equal(dueEmpty.spoken, '十分钟到啦！')

  assert.match(formatTimerListReply([{ durationMs: 600000, remainingMs: 120000, label: '关火' }]).spoken, /关火还剩两分钟/)
  assert.match(formatTimerCancelReply({ cancelledCount: 1 }, { variantIndex: 0 }).spoken, /取消/)
  assert.match(formatTimerErrorReply('timeout').spoken, /没记住/)
  assertValidProtocol(buildClarifyReply({ variantIndex: 0 }))
  assertValidProtocol(buildRecallUnknownReply({ variantIndex: 0 }))
})
