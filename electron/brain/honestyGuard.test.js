const test = require('node:test')
const assert = require('node:assert/strict')
const { checkSentenceHonesty, shouldDeferShortOpener } = require('./honestyGuard')

test('checkSentenceHonesty 拦截四类违规并放行情感陪伴与真实附和', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0)

  // 1. 空头承诺
  const p1 = checkSentenceHonesty('十分钟后我来叫你哦！', { now, hasTimerSuccess: false })
  assert.equal(p1.blocked, true)
  assert.equal(p1.code, 'false_promise')

  const p2 = checkSentenceHonesty('十分钟后我来关火哦！', { now, hasTimerSuccess: false })
  assert.equal(p2.blocked, true)
  assert.equal(p2.code, 'false_promise')

  const p3 = checkSentenceHonesty('我记下来啦，明天提醒你！', { now, hasTimerSuccess: false })
  assert.equal(p3.blocked, true)
  assert.equal(p3.code, 'false_promise')

  // 合法情感陪伴不拦
  assert.equal(checkSentenceHonesty('我陪着你呢，别怕呀。', { now }).blocked, false)
  assert.equal(checkSentenceHonesty('我给你捏捏肩吧！', { now }).blocked, false)
  assert.equal(checkSentenceHonesty('好，十分钟后我叫你关火。', { now, hasTimerSuccess: true }).blocked, false)

  // 2. 编造时间
  const t1 = checkSentenceHonesty('现在是中午十二点哦！', { now, hasClockResult: false })
  assert.equal(t1.blocked, true)
  assert.equal(t1.code, 'fabricated_time')
  assert.match(t1.replacement, /下午五点零五分/)

  assert.equal(checkSentenceHonesty('晚上要早点睡哦！', { now }).blocked, false)

  // 3. 编造天气
  const w1 = checkSentenceHonesty('今天下雨啦！我好开心呀！', {
    now,
    userText: '外面今天下雨了吗',
  })
  assert.equal(w1.blocked, true)
  assert.equal(w1.code, 'fabricated_weather')

  // 主人主动说了下雨（含无关问句），附和不拦
  assert.equal(
    checkSentenceHonesty('下雨是有点烦呢，记得撑伞。', {
      now,
      userText: '下雨了好烦',
    }).blocked,
    false
  )
  assert.equal(
    checkSentenceHonesty('下雨是有点烦呢，不过我陪着你呀。', {
      now,
      userText: '下雨了好烦呀，你开心吗？',
    }).blocked,
    false
  )
  // 泛化天气闲聊不拦
  assert.equal(
    checkSentenceHonesty('下雨天最适合睡觉啦。', { now, userText: '聊聊吧' }).blocked,
    false
  )

  // 4. 编造回忆
  const r1 = checkSentenceHonesty('记得呢！你那天说想和我一起做手工。', {
    now,
    historyTexts: ['你好呀'],
  })
  assert.equal(r1.blocked, true)
  assert.equal(r1.code, 'fabricated_recall')

  // 真实会话出现过则不拦
  assert.equal(
    checkSentenceHonesty('我记得你刚才说想和我一起做手工呀。', {
      now,
      historyTexts: ['明天想和你一起做手工'],
    }).blocked,
    false
  )
  // 诚实承认不记得不拦
  assert.equal(
    checkSentenceHonesty('我记不太清啦，再讲讲好不好？', { now }).blocked,
    false
  )
})

test('shouldDeferShortOpener 仅暂缓极短应承首句', () => {
  assert.equal(shouldDeferShortOpener('好呀，'), true)
  assert.equal(shouldDeferShortOpener('没问题！'), true)
  assert.equal(shouldDeferShortOpener('记得呢！'), true)
  assert.equal(shouldDeferShortOpener('今天天气真的不错呀。'), false)
})
