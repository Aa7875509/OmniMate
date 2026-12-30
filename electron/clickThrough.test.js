const test = require('node:test')
const assert = require('node:assert/strict')
const { computeShouldIgnoreMouse, createClickThroughController } = require('./clickThrough')

test('computeShouldIgnoreMouse 在领养前、拖动中、弹窗打开时硬锁不穿透', () => {
  assert.equal(
    computeShouldIgnoreMouse({ adopted: false, dragging: false, modalOpen: false, ignoreRequested: true }),
    false
  )
  assert.equal(
    computeShouldIgnoreMouse({ adopted: true, dragging: true, modalOpen: false, ignoreRequested: true }),
    false
  )
  assert.equal(
    computeShouldIgnoreMouse({ adopted: true, dragging: false, modalOpen: true, ignoreRequested: true }),
    false
  )
  assert.equal(
    computeShouldIgnoreMouse({ adopted: true, dragging: false, modalOpen: false, ignoreRequested: false }),
    false
  )
  assert.equal(
    computeShouldIgnoreMouse({ adopted: true, dragging: false, modalOpen: false, ignoreRequested: true }),
    true
  )
})

test('createClickThroughController 对相同状态去重并在解锁后恢复穿透', () => {
  const calls = []
  const ctl = createClickThroughController({
    adopted: false,
    onApply: (val) => calls.push(val),
  })

  assert.equal(ctl.setIgnoreRequested(true), false)
  assert.deepEqual(calls, [false])

  // Repeated same effective state must not trigger redundant onApply
  assert.equal(ctl.setIgnoreRequested(true), false)
  assert.deepEqual(calls, [false])

  // Adopting with pending ignoreRequested immediately enables click-through
  assert.equal(ctl.setAdopted(true), true)
  assert.deepEqual(calls, [false, true])

  // Drag lock disables click-through and restores on release
  assert.equal(ctl.setDragging(true), false)
  assert.equal(ctl.setDragging(false), true)
  assert.deepEqual(calls, [false, true, false, true])

  // Modal lock disables click-through and restores on close
  assert.equal(ctl.setModalOpen(true), false)
  assert.equal(ctl.setModalOpen(false), true)
  assert.deepEqual(calls, [false, true, false, true, false, true])

  // Moving back onto character disables click-through
  assert.equal(ctl.setIgnoreRequested(false), false)
  assert.deepEqual(calls, [false, true, false, true, false, true, false])
})
