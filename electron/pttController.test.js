const test = require('node:test')
const assert = require('node:assert/strict')
const {
  BOSS_KEY_ACCELERATOR,
  normalizeAccelerator,
  createPttController,
} = require('./pttController')

test('normalizeAccelerator 正确映射跨平台热键并拒绝非法写法', () => {
  assert.equal(BOSS_KEY_ACCELERATOR, 'CommandOrControl+Shift+H')
  assert.equal(normalizeAccelerator('Option+Space', 'darwin'), 'Alt+Space')
  assert.equal(normalizeAccelerator('Ctrl+Space', 'win32'), 'Control+Space')
  assert.equal(normalizeAccelerator('CmdOrCtrl+Shift+H', 'darwin'), 'CommandOrControl+Shift+H')
  assert.equal(normalizeAccelerator('cmd+k', 'darwin'), 'Command+K')
  assert.equal(normalizeAccelerator('alt+shift+space', 'darwin'), 'Alt+Shift+Space')

  assert.equal(normalizeAccelerator('', 'darwin'), null)
  assert.equal(normalizeAccelerator('Space', 'darwin'), null) // no modifier
  assert.equal(normalizeAccelerator('Option+Shift', 'darwin'), null) // no primary key
  assert.equal(normalizeAccelerator('Alt+A+B', 'darwin'), null) // two primary keys
  assert.equal(normalizeAccelerator('Alt+InvalidKey', 'darwin'), null)
})

test('createPttController 短按 < 300ms 触发误触丢弃且不提交 (AC-09)', () => {
  let t = 1000
  const events = []
  const ptt = createPttController({
    now: () => t,
    onStart: (e) => events.push({ type: 'start', ...e }),
    onCommit: (e) => events.push({ type: 'commit', ...e }),
    onDiscard: (e) => events.push({ type: 'discard', ...e }),
    onCancel: (e) => events.push({ type: 'cancel', ...e }),
  })

  ptt.start({ mode: 'hold' })
  assert.equal(ptt.isActive(), true)
  t += 220
  const res = ptt.stop()
  assert.equal(res.action, 'discard')
  assert.equal(res.reason, 'too-short')
  assert.equal(ptt.isActive(), false)
  assert.deepEqual(events.map((e) => e.type), ['start', 'discard'])
  ptt.dispose()
})

test('createPttController 长按 >= 300ms 提交且支持全局热键开关 (AC-08)', () => {
  let t = 2000
  const events = []
  const ptt = createPttController({
    now: () => t,
    onStart: (e) => events.push({ type: 'start', ...e }),
    onCommit: (e) => events.push({ type: 'commit', ...e }),
    onDiscard: (e) => events.push({ type: 'discard', ...e }),
    onCancel: (e) => events.push({ type: 'cancel', ...e }),
  })

  // Global toggle short interval -> discard
  ptt.toggleFromGlobalShortcut()
  t += 150
  const shortToggle = ptt.toggleFromGlobalShortcut()
  assert.equal(shortToggle.action, 'discard')

  // Global toggle valid interval -> commit
  ptt.toggleFromGlobalShortcut()
  t += 950
  const validToggle = ptt.toggleFromGlobalShortcut()
  assert.equal(validToggle.action, 'commit')
  assert.equal(validToggle.durationMs, 950)
  assert.deepEqual(events.map((e) => e.type), ['start', 'discard', 'start', 'commit'])
  ptt.dispose()
})

test('createPttController 到达 25s 上限自动提交并支持 cancel 清理定时器', () => {
  let t = 0
  let scheduledFn = null
  let clearedCount = 0
  const events = []

  const ptt = createPttController({
    maxDurationMs: 25000,
    now: () => t,
    setTimeoutFn: (fn) => {
      scheduledFn = fn
      return 42
    },
    clearTimeoutFn: () => {
      clearedCount += 1
      scheduledFn = null
    },
    onStart: (e) => events.push({ type: 'start', ...e }),
    onCommit: (e) => events.push({ type: 'commit', ...e }),
    onDiscard: (e) => events.push({ type: 'discard', ...e }),
    onCancel: (e) => events.push({ type: 'cancel', ...e }),
  })

  ptt.start({ mode: 'hold' })
  t = 25000
  assert.equal(typeof scheduledFn, 'function')
  scheduledFn()
  assert.equal(ptt.isActive(), false)
  assert.equal(events[1].type, 'commit')
  assert.equal(events[1].reason, 'max-duration')

  ptt.start({ mode: 'toggle' })
  const cancelRes = ptt.cancel('hidden')
  assert.equal(cancelRes.action, 'cancel')
  assert.equal(cancelRes.reason, 'hidden')
  assert.equal(clearedCount, 1)
  assert.equal(scheduledFn, null)
  ptt.dispose()
})
