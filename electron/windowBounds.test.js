const test = require('node:test')
const assert = require('node:assert/strict')
const {
  ADOPT_WINDOW_SIZE,
  getCenteredBounds,
  getBottomRightBounds,
  resolveRestoredPetBounds,
  isPointInTopRightZone,
  computeDraggedBounds,
} = require('./windowBounds')

test('将窗口定位到工作区右下角并留出边距', () => {
  const bounds = getBottomRightBounds(
    { x: 0, y: 25, width: 1440, height: 875 },
    { width: 260, height: 380 },
    20
  )
  assert.deepEqual(bounds, {
    x: 1160,
    y: 500,
    width: 260,
    height: 380
  })
})

test('工作区小于默认尺寸时不会超出边界', () => {
  const bounds = getBottomRightBounds(
    { x: 10, y: 30, width: 200, height: 300 },
    { width: 260, height: 380 },
    20
  )
  assert.deepEqual(bounds, {
    x: 10,
    y: 30,
    width: 200,
    height: 300
  })
})

test('正确识别鼠标是否进入窗口右上角热区', () => {
  const bounds = { x: 1000, y: 500, width: 260, height: 380 }
  assert.equal(isPointInTopRightZone({ x: 1240, y: 520 }, bounds), true)
  assert.equal(isPointInTopRightZone({ x: 1020, y: 520 }, bounds), false)
  assert.equal(isPointInTopRightZone({ x: 1240, y: 800 }, bounds), false)
  assert.equal(isPointInTopRightZone({ x: 1300, y: 520 }, bounds), false)
})

test('长按拖动窗口时按光标位移计算新位置且保持尺寸不变', () => {
  const next = computeDraggedBounds(
    { x: 1160, y: 500, width: 260, height: 380 },
    { x: 1280, y: 690 },
    { x: 960.4, y: 420.6 }
  )
  assert.deepEqual(next, {
    x: 840,
    y: 231,
    width: 260,
    height: 380
  })
})

test('getCenteredBounds 在工作区内居中且不超过工作区尺寸', () => {
  const centered = getCenteredBounds({ x: 0, y: 25, width: 1440, height: 875 }, ADOPT_WINDOW_SIZE)
  assert.deepEqual(centered, {
    x: 460,
    y: 163,
    width: 520,
    height: 600,
  })

  const clamped = getCenteredBounds({ x: 10, y: 20, width: 400, height: 500 }, ADOPT_WINDOW_SIZE)
  assert.deepEqual(clamped, {
    x: 10,
    y: 20,
    width: 400,
    height: 500,
  })
})

test('resolveRestoredPetBounds 支持多屏记忆、边缘钳制与拔屏自动复位 (AC-07)', () => {
  const primary = { x: 0, y: 25, width: 1440, height: 875 }
  const external = { x: 1440, y: 0, width: 1920, height: 1080 }

  // No saved position -> bottom-right of primary
  assert.deepEqual(
    resolveRestoredPetBounds(null, [primary, external], primary),
    getBottomRightBounds(primary)
  )

  // Valid position on primary -> kept
  assert.deepEqual(
    resolveRestoredPetBounds({ x: 300, y: 200 }, [primary, external], primary),
    { x: 300, y: 200, width: 260, height: 380 }
  )

  // Valid position on external display -> kept
  assert.deepEqual(
    resolveRestoredPetBounds({ x: 2800, y: 500 }, [primary, external], primary),
    { x: 2800, y: 500, width: 260, height: 380 }
  )

  // External display unplugged -> reset to primary bottom-right
  assert.deepEqual(
    resolveRestoredPetBounds({ x: 2800, y: 500 }, [primary], primary),
    getBottomRightBounds(primary)
  )

  // Center inside primary but slightly overflowing top/right -> clamped cleanly
  assert.deepEqual(
    resolveRestoredPetBounds({ x: 1280, y: -10 }, [primary], primary),
    { x: 1180, y: 25, width: 260, height: 380 }
  )
})
