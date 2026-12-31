const test = require('node:test')
const assert = require('node:assert/strict')
const { MAX_ACTIVE_TIMERS, MAX_BUSY_QUEUE_MS, createTimerManager } = require('./timerManager')

function createFakeClock(startMs = 1_700_000_000_000) {
  let time = startMs
  let nextId = 1
  const tasks = new Map()
  return {
    now: () => time,
    setTimeoutFn: (fn, ms) => {
      const id = nextId++
      tasks.set(id, { fn, runAt: time + ms })
      return id
    },
    clearTimeoutFn: (id) => {
      tasks.delete(id)
    },
    advanceBy: (ms) => {
      time += ms
      while (true) {
        let earliestId = null
        let earliest = null
        for (const [id, t] of tasks.entries()) {
          if (t.runAt <= time && (!earliest || t.runAt < earliest.runAt)) {
            earliest = t
            earliestId = id
          }
        }
        if (earliestId === null) break
        tasks.delete(earliestId)
        earliest.fn()
      }
    },
    jumpTo: (ms) => {
      time = ms
    },
  }
}

test('timerManager 复核时长范围、数量上限、label 安全/截断及查询取消', () => {
  const clock = createFakeClock()
  const mgr = createTimerManager({
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
  })

  assert.equal(mgr.handleRequest({ requestId: '1', op: 'set', durationMs: 5000 }).reason, 'too_short')
  assert.equal(mgr.handleRequest({ requestId: '2', op: 'set', durationMs: 3 * 3600 * 1000 }).reason, 'too_long')
  assert.equal(mgr.handleRequest({ requestId: '3', op: 'set', durationMs: 60000, label: '去做我女朋友' }).reason, 'invalid_label')

  const longLabel = '关火看锅'.repeat(15)
  const r = mgr.handleRequest({ requestId: '4', op: 'set', durationMs: 60000, label: longLabel })
  assert.equal(r.ok, true)
  assert.ok(r.timer.label.length <= 30)

  for (let i = 1; i < MAX_ACTIVE_TIMERS; i++) {
    assert.equal(mgr.handleRequest({ requestId: `t-${i}`, op: 'set', durationMs: 60000, label: `任务${i}` }).ok, true)
  }
  assert.equal(mgr.handleRequest({ requestId: 'over', op: 'set', durationMs: 60000, label: '溢出' }).reason, 'limit')
  assert.equal(mgr.handleRequest({ requestId: 'list', op: 'list' }).timers.length, MAX_ACTIVE_TIMERS)

  const cancelled = mgr.handleRequest({ requestId: 'c', op: 'cancel' })
  assert.equal(cancelled.cancelledCount, MAX_ACTIVE_TIMERS)
  assert.equal(mgr.getActiveCount(), 0)
  mgr.dispose()
})

test('timerManager 支持说话中排队 <=10s、超时气泡兜底、静音模式与睡醒补提醒', () => {
  const clock = createFakeClock()
  let busy = true
  let silent = false
  let ready = true
  const events = []

  const mgr = createTimerManager({
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    isBusy: () => busy,
    isSilent: () => silent,
    isWorkerReady: () => ready,
    onNotify: (d) => events.push({ kind: 'notify', spoken: d.spoken, delayed: d.delayedBySleep }),
    onSpeakDue: (d) => events.push({ kind: 'speak', spoken: d.spoken }),
    onBubbleFallback: (d) => events.push({ kind: 'bubble', spoken: d.spoken }),
  })

  // 1. 说话中到点 → 排队，5s 后空闲即开口
  mgr.handleRequest({ requestId: '1', op: 'set', durationMs: 10000, label: '关火' })
  clock.advanceBy(10000)
  assert.deepEqual(events.map((e) => e.kind), ['notify'])
  busy = false
  clock.advanceBy(5000)
  mgr.flushQueue()
  assert.deepEqual(events.map((e) => e.kind), ['notify', 'speak'])

  // 2. 说话中到点且超 10s 未结束 → 气泡兜底不重叠语音
  events.length = 0
  busy = true
  mgr.handleRequest({ requestId: '2', op: 'set', durationMs: 10000, label: '喝水' })
  clock.advanceBy(10000)
  assert.deepEqual(events.map((e) => e.kind), ['notify'])
  clock.advanceBy(MAX_BUSY_QUEUE_MS)
  assert.deepEqual(events.map((e) => e.kind), ['notify', 'bubble'])

  // 3. 静音模式到点 → 只发通知与气泡
  events.length = 0
  busy = false
  silent = true
  mgr.handleRequest({ requestId: '3', op: 'set', durationMs: 10000, label: '伸懒腰' })
  clock.advanceBy(10000)
  assert.deepEqual(events.map((e) => e.kind), ['notify', 'bubble'])

  // 4. 睡眠唤醒补提醒 + 重排未过点计时器
  events.length = 0
  silent = false
  mgr.handleRequest({ requestId: '4', op: 'set', durationMs: 60000, label: '开会' })
  mgr.handleRequest({ requestId: '5', op: 'set', durationMs: 180000, label: '关火' })
  clock.jumpTo(clock.now() + 120000)
  assert.equal(mgr.handleSystemResume(), 1)
  assert.equal(events[0].delayed, true)
  assert.match(events[0].spoken, /刚才睡着了，晚了一点/)
  assert.equal(mgr.getActiveCount(), 1)
  events.length = 0
  clock.advanceBy(60000)
  assert.equal(mgr.getActiveCount(), 0)
  assert.match(events[0].spoken, /关火/)
  assert.equal(events[0].delayed, false)

  mgr.dispose()
})
