const test = require('node:test')
const assert = require('node:assert/strict')

const EXPECTED_EXPRESSIONS = [
  'neutral',
  'happy',
  'shy',
  'curious',
  'pout',
  'sad',
  'surprised',
  'sleepy',
  'relaxed',
]

async function loadModule() {
  return import('../src/utils/expressionTransition.mjs')
}

test('所有 9 个表情均有完整且合法的姿态与过渡配置', async () => {
  const { EXPRESSION_PROFILES } = await loadModule()
  for (const id of EXPECTED_EXPRESSIONS) {
    const profile = EXPRESSION_PROFILES[id]
    assert.ok(profile, `缺少表情配置: ${id}`)
    assert.ok(Number.isFinite(profile.duration) && profile.duration > 0, `${id}.duration 必须为正数`)
    assert.ok(Number.isFinite(profile.breathRate) && profile.breathRate > 0, `${id}.breathRate 必须为正数`)
    assert.ok(Number.isFinite(profile.tilt), `${id}.tilt 必须为有限数字`)
    assert.ok(Number.isFinite(profile.dipY), `${id}.dipY 必须为有限数字`)
  }
})

test('shouldUseBlinkBridge 在所有跨表情切换时启用微眨眼过渡', async () => {
  const { shouldUseBlinkBridge } = await loadModule()
  assert.equal(shouldUseBlinkBridge('happy', 'happy'), false)
  assert.equal(shouldUseBlinkBridge('relaxed', 'relaxed'), false)

  assert.equal(shouldUseBlinkBridge('neutral', 'relaxed'), true)
  assert.equal(shouldUseBlinkBridge('relaxed', 'happy'), true)
  assert.equal(shouldUseBlinkBridge('neutral', 'happy'), true)
  assert.equal(shouldUseBlinkBridge('happy', 'sad'), true)
  assert.equal(shouldUseBlinkBridge('curious', 'surprised'), true)
})

test('evaluateExpressionTransition 在闭眼峰值处严格单帧切换且零双脸重影', async () => {
  const { evaluateExpressionTransition } = await loadModule()

  assert.deepEqual(evaluateExpressionTransition(0, true), { faceAlpha: 0, blinkOverlay: 0 })
  assert.deepEqual(evaluateExpressionTransition(1, true), { faceAlpha: 1, blinkOverlay: 0 })

  let prevBlink = -1
  for (let i = 0; i <= 100; i++) {
    const t = i / 100
    const res = evaluateExpressionTransition(t, true)
    assert.ok(res.faceAlpha === 0 || res.faceAlpha === 1, `t=${t} 处不得出现半透明双脸重影`)
    assert.ok(res.blinkOverlay >= 0 && res.blinkOverlay <= 1)

    if (t < 0.44) {
      assert.equal(res.faceAlpha, 0, `t=${t} 闭眼完成前 faceAlpha 必须为 0`)
    } else {
      assert.equal(res.faceAlpha, 1, `t=${t} 闭眼峰值后 faceAlpha 必须为 1`)
    }

    if (t <= 0.36) {
      assert.ok(res.blinkOverlay >= prevBlink - 1e-12, `t=${t} 闭眼阶段 blinkOverlay 应单调递增`)
    }
    if (t >= 0.36 && t <= 0.52) {
      assert.equal(res.blinkOverlay, 1, `t=${t} 应保持闭眼遮罩为 1`)
    }
    if (t >= 0.52) {
      assert.ok(res.blinkOverlay <= prevBlink + 1e-12, `t=${t} 睁眼阶段 blinkOverlay 应单调递减`)
    }
    prevBlink = res.blinkOverlay
  }

  assert.deepEqual(evaluateExpressionTransition(0, false), { faceAlpha: 0, blinkOverlay: 0 })
  assert.deepEqual(evaluateExpressionTransition(1, false), { faceAlpha: 1, blinkOverlay: 0 })
  assert.equal(evaluateExpressionTransition(0.5, false).blinkOverlay, 0)
})

test('快速连续切换表情时状态保持有界并最终稳定到最后一个目标表情', async () => {
  const { createTransitionState, beginTransition, stepTransition } = await loadModule()
  const tr = createTransitionState('neutral')

  beginTransition(tr, 'happy')
  const s1 = stepTransition(tr, tr.duration * 0.3)
  assert.ok(s1.faceAlpha >= 0 && s1.faceAlpha <= 1)
  assert.ok(s1.blinkOverlay >= 0 && s1.blinkOverlay <= 1)

  beginTransition(tr, 'shy')
  assert.equal(tr.from, 'neutral')
  assert.equal(tr.to, 'shy')
  const s2 = stepTransition(tr, tr.duration * 0.6)
  assert.ok(s2.faceAlpha >= 0 && s2.faceAlpha <= 1)
  assert.ok(s2.blinkOverlay >= 0 && s2.blinkOverlay <= 1)

  beginTransition(tr, 'pout')
  assert.equal(tr.from, 'shy')
  assert.equal(tr.to, 'pout')

  let last
  for (let i = 0; i < 40; i++) {
    last = stepTransition(tr, 0.02)
    assert.ok(last.faceAlpha >= 0 && last.faceAlpha <= 1)
    assert.ok(last.blinkOverlay >= 0 && last.blinkOverlay <= 1)
  }
  assert.equal(tr.from, 'pout')
  assert.equal(tr.to, 'pout')
  assert.equal(tr.progress, 1)
  assert.equal(tr.useBlinkBridge, false)
  assert.deepEqual(last, { faceAlpha: 1, blinkOverlay: 0 })
})
