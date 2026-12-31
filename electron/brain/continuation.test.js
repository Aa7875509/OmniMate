const test = require('node:test')
const assert = require('node:assert/strict')
const { createContinuationController } = require('./continuation')

function createManualTimers() {
  let nextId = 1
  const map = new Map()
  return {
    setTimeoutFn: (fn, ms) => {
      const id = nextId++
      map.set(id, { fn, ms })
      return id
    },
    clearTimeoutFn: (id) => {
      map.delete(id)
    },
    runAll: () => {
      const items = [...map.values()]
      map.clear()
      for (const item of items) item.fn()
    },
    count: () => map.size,
  }
}

test('continuation 挂起尾词不完整句、0.7s 接话合并并限制最多拼接 2 次', () => {
  const timers = createManualTimers()
  const committed = []
  const ctrl = createContinuationController({
    waitMs: 800,
    maxMerges: 2,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onCommit: (text, meta) => committed.push({ text, ...meta }),
  })

  // 1. 0.7s 后又开口接上完整句（AC-13）
  assert.equal(ctrl.submitTranscript('我想问一下那个…', 1), true)
  assert.equal(ctrl.hasPending(), true)
  assert.equal(timers.count(), 1)
  ctrl.notifySpeechActive(true)
  assert.equal(timers.count(), 0)
  assert.equal(ctrl.submitTranscript('明天星期几', 1), false)
  assert.deepEqual(committed, [{ text: '我想问一下那个，明天星期几', generation: 1, mergeCount: 1 }])

  // 2. 无人接话，超时按原句提交
  committed.length = 0
  ctrl.submitTranscript('今天那个', 2)
  timers.runAll()
  assert.deepEqual(committed, [{ text: '今天那个', generation: 2, mergeCount: 0 }])

  // 3. 连续 3 段不完整句，最多拼 2 次即强制提交
  committed.length = 0
  assert.equal(ctrl.submitTranscript('我觉得那个', 3), true)
  assert.equal(ctrl.submitTranscript('就是', 3), true)
  assert.equal(ctrl.submitTranscript('还有', 3), false)
  assert.equal(committed.length, 1)
  assert.equal(committed[0].mergeCount, 2)
  assert.equal(committed[0].text, '我觉得那个，就是，还有')

  // 4. reset 清空
  ctrl.submitTranscript('然后', 4)
  ctrl.reset()
  assert.equal(ctrl.hasPending(), false)
  assert.equal(timers.count(), 0)
})
