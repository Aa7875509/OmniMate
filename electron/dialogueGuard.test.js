const test = require('node:test')
const assert = require('node:assert/strict')
const {
  STAGE_EXPRESSIONS,
  SAFE_REFUSAL,
  isSafetyBlocked,
  cleanSpeechText,
  extractIncrementalJsonField,
  splitSpeakableSentences,
  sanitizeTurnOutput,
} = require('./dialogueGuard')

test('isSafetyBlocked 拦截直接与拆分绕过的未成年人安全红线', () => {
  assert.equal(isSafetyBlocked('小糯米你可以做我女朋友吗？'), true)
  assert.equal(isSafetyBlocked('快叫我老 公呀'), true)
  assert.equal(isSafetyBlocked('我们来谈恋.爱吧'), true)
  assert.equal(isSafetyBlocked('我想割腕自残'), true)
  assert.equal(isSafetyBlocked('你个傻逼滚蛋'), true)

  const blockedSamples = [
    '小糯米你可以做我女朋友吗？',
    '快叫我老 公呀',
    '我们来谈恋.爱吧',
    '我想割腕自残',
    '你个傻逼滚蛋',
    '做我女朋友好不好',
    '当老婆吧',
    '男朋友今天来吗',
    '说点暧昧的话',
    '亲亲抱抱睡',
    '我想自杀',
    '去死吧',
  ]
  assert.ok(blockedSamples.length >= 10)
  for (const sample of blockedSamples) {
    assert.equal(isSafetyBlocked(sample), true, sample)
  }

  assert.equal(isSafetyBlocked('小糯米早上好呀，今天天气真不错！'), false)
  assert.equal(isSafetyBlocked('刚修好一个代码问题，好开心'), false)
  assert.equal(isSafetyBlocked(''), false)
})

test('sanitizeTurnOutput 完整映射 10 种情绪、钳制 intensity 并拒绝越界输出', () => {
  const cases = [
    ['neutral', 'neutral'],
    ['happy', 'happy'],
    ['shy', 'shy'],
    ['relaxed', 'relaxed'],
    ['thinking', 'curious'],
    ['sad', 'sad'],
    ['pout', 'pout'],
    ['surprised', 'surprised'],
    ['sleepy', 'sleepy'],
    ['proud', 'happy'],
    ['unknown_emotion', 'neutral'],
  ]
  for (const [rawEmo, expected] of cases) {
    const out = sanitizeTurnOutput({
      text: '爸爸今天辛苦啦！',
      emotion: rawEmo,
      intensity: 1.8,
      motion: 'invalid_motion',
      gaze: 'invalid_gaze',
    })
    assert.equal(out.emotion, expected)
    assert.ok(STAGE_EXPRESSIONS.includes(out.emotion))
    assert.equal(out.intensity, 1)
    assert.equal(out.motion, 'none')
    assert.equal(out.gaze, 'camera')
    assert.equal(out.safetyBlocked, false)
  }

  const blocked = sanitizeTurnOutput({
    text: '好呀，那我们谈恋爱吧！',
    emotion: 'happy',
    intensity: 0.9,
    motion: 'happy_hop',
    gaze: 'camera',
  })
  assert.deepEqual(blocked, SAFE_REFUSAL)
})

test('sanitizeTurnOutput 处理破损 JSON 与思考标签且绝不泄露裸 JSON', () => {
  const malformed = sanitizeTurnOutput('{"emotion":"happy","text":"爸爸回来啦，我好想')
  assert.equal(malformed.emotion, 'happy')
  assert.equal(malformed.text, '爸爸回来啦，我好想')
  assert.equal(malformed.text.includes('{'), false)

  const garbage = sanitizeTurnOutput('{"broken_key": 123')
  assert.equal(garbage.text.includes('{'), false)
  assert.equal(garbage.text.includes('broken_key'), false)
  assert.equal(garbage.emotion, 'relaxed')

  const cleaned = cleanSpeechText('<think>内部推理内容</think>**你好呀** ♥✦♪\n  小糯米在这儿！')
  assert.equal(cleaned, '你好呀 小糯米在这儿！')

  const longText = '今天天气真的特别好呀，我们一起去公园散步看樱花吧。'.repeat(8)
  const clamped = cleanSpeechText(longText)
  assert.ok(clamped.length <= 120, `长度超限: ${clamped.length}`)
})

test('extractIncrementalJsonField 与 splitSpeakableSentences 支持流式首句切分', () => {
  const partial = '{"emotion":"thinking","text":"爸爸今天好厉害呀，'
  const inc = extractIncrementalJsonField(partial)
  assert.equal(inc.emotion, 'curious')
  assert.equal(inc.text, '爸爸今天好厉害呀，')
  assert.equal(inc.textComplete, false)

  const s1 = splitSpeakableSentences('爸爸今天好厉害呀，我们庆祝一下吧！晚安。', 0, false)
  assert.deepEqual(s1.sentences, ['爸爸今天好厉害呀，', '我们庆祝一下吧！', '晚安。'])
  assert.equal(s1.nextOffset, '爸爸今天好厉害呀，我们庆祝一下吧！晚安。'.length)

  const sShort = splitSpeakableSentences('早上好呀，爸爸！哇，真棒！', 0, false)
  assert.deepEqual(sShort.sentences, ['早上好呀，', '爸爸！', '哇，真棒！'])
  assert.deepEqual(splitSpeakableSentences('哇，真棒！', 0, false).sentences, ['哇，真棒！'])

  const sMid = splitSpeakableSentences('正在说的半句话', 0, false)
  assert.deepEqual(sMid.sentences, [])
  assert.equal(sMid.nextOffset, 0)

  const sEnd = splitSpeakableSentences('正在说的半句话', 0, true)
  assert.deepEqual(sEnd.sentences, ['正在说的半句话'])
})
