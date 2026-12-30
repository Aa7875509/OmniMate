const test = require('node:test')
const assert = require('node:assert/strict')

async function loadModule() {
  return import('../src/utils/stagePerf.mjs')
}

test('computeTargetFrameIntervalMs 隐藏时返回 null，活跃态 30fps，待机态 18fps', async () => {
  const {
    ACTIVE_FRAME_INTERVAL_MS,
    IDLE_FRAME_INTERVAL_MS,
    computeTargetFrameIntervalMs,
  } = await loadModule()

  assert.equal(computeTargetFrameIntervalMs({ visible: false, documentHidden: false }), null)
  assert.equal(computeTargetFrameIntervalMs({ visible: true, documentHidden: true }), null)
  assert.equal(computeTargetFrameIntervalMs({ visible: false, documentHidden: true, isSpeaking: true }), null)

  assert.equal(computeTargetFrameIntervalMs({ visible: true, documentHidden: false }), IDLE_FRAME_INTERVAL_MS)

  const activeFlags = [
    'isSpeaking',
    'hovered',
    'dragging',
    'pttActive',
    'hasParticles',
    'hopping',
    'wobbling',
    'blinking',
    'transitioning',
  ]
  for (const flag of activeFlags) {
    assert.equal(
      computeTargetFrameIntervalMs({ visible: true, documentHidden: false, [flag]: true }),
      ACTIVE_FRAME_INTERVAL_MS,
      `${flag}=true 时应切换到活跃帧率`
    )
  }
})

test('sampleAlphaMask 正确处理越界、非法遮罩、透明区、邻域命中与阈值', async () => {
  const { sampleAlphaMask } = await loadModule()

  assert.equal(sampleAlphaMask(null, 0.5, 0.5), false)
  assert.equal(sampleAlphaMask({ width: 0, height: 10, alpha: new Uint8Array(0) }, 0.5, 0.5), false)

  const width = 10
  const height = 10
  const alpha = new Uint8Array(width * height)
  // Place a pixel at (5, 5) with alpha 200 and a dim pixel at (1, 1) with alpha 10
  alpha[5 * width + 5] = 200
  alpha[1 * width + 1] = 10
  const mask = { width, height, alpha }

  assert.equal(sampleAlphaMask(mask, -0.01, 0.5), false)
  assert.equal(sampleAlphaMask(mask, 1.01, 0.5), false)
  assert.equal(sampleAlphaMask(mask, Number.NaN, 0.5), false)

  // Transparent far away
  assert.equal(sampleAlphaMask(mask, 0.9, 0.9, 1, 16), false)

  // Direct hit on opaque pixel
  assert.equal(sampleAlphaMask(mask, 0.55, 0.55, 0, 16), true)

  // Neighbor hit within radiusPx = 2 (pixel (3, 5) is 2px from (5, 5))
  assert.equal(sampleAlphaMask(mask, 0.35, 0.55, 1, 16), false)
  assert.equal(sampleAlphaMask(mask, 0.35, 0.55, 2, 16), true)

  // Alpha threshold check on dim pixel at (1, 1)
  assert.equal(sampleAlphaMask(mask, 0.15, 0.15, 0, 16), false)
  assert.equal(sampleAlphaMask(mask, 0.15, 0.15, 0, 10), true)
})
