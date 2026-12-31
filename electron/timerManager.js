const crypto = require('crypto')
const { isSafetyBlocked } = require('./dialogueGuard')
const { MAX_TIMER_MS, MIN_TIMER_MS } = require('./brain/numbers')
const { MAX_TIMER_LABEL_CHARS, formatTimerDueReply, sanitizeTimerLabel } = require('./brain/tools')

const MAX_ACTIVE_TIMERS = 5
const MAX_BUSY_QUEUE_MS = 10 * 1000

/**
 * 创建主进程倒计时管理器（内存态，D21 关掉应用不保留）。
 * 不信任 worker 传来的参数，统一在此复核 durationMs、数量上限与 label 安全性/长度。
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {(fn: () => void, ms: number) => any} [options.setTimeoutFn]
 * @param {(handle: any) => void} [options.clearTimeoutFn]
 * @param {() => boolean} [options.isBusy] 当前是否在说话或思考
 * @param {() => boolean} [options.isSilent] 是否为静音/仅文字模式
 * @param {() => boolean} [options.isWorkerReady]
 * @param {(due: { id: string, label: string, durationMs: number, spoken: string, emotion: string, motion: string, delayedBySleep: boolean }) => void} [options.onNotify]
 * @param {(due: { id: string, label: string, durationMs: number, spoken: string, emotion: string, motion: string, delayedBySleep: boolean }) => void} [options.onSpeakDue]
 * @param {(due: { id: string, label: string, durationMs: number, spoken: string, emotion: string, motion: string, delayedBySleep: boolean }) => void} [options.onBubbleFallback]
 */
function createTimerManager(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const setTimeoutFn = typeof options.setTimeoutFn === 'function' ? options.setTimeoutFn : setTimeout
  const clearTimeoutFn = typeof options.clearTimeoutFn === 'function' ? options.clearTimeoutFn : clearTimeout
  const isBusy = typeof options.isBusy === 'function' ? options.isBusy : () => false
  const isSilent = typeof options.isSilent === 'function' ? options.isSilent : () => false
  const isWorkerReady = typeof options.isWorkerReady === 'function' ? options.isWorkerReady : () => true
  const onNotify = typeof options.onNotify === 'function' ? options.onNotify : () => {}
  const onSpeakDue = typeof options.onSpeakDue === 'function' ? options.onSpeakDue : () => {}
  const onBubbleFallback = typeof options.onBubbleFallback === 'function' ? options.onBubbleFallback : () => {}

  /** @type {Map<string, { id: string, label: string, durationMs: number, dueAt: number, handle: any }>} */
  const timers = new Map()
  /** @type {Array<{ id: string, label: string, durationMs: number, spoken: string, emotion: string, motion: string, delayedBySleep: boolean, queuedAt: number, fallbackHandle: any }>} */
  const busyQueue = []

  function clearHandle(handle) {
    if (handle !== null && handle !== undefined) {
      try {
        clearTimeoutFn(handle)
      } catch {
        // ignore
      }
    }
  }

  function listTimers() {
    const current = now()
    return [...timers.values()]
      .sort((a, b) => a.dueAt - b.dueAt)
      .map((t) => ({
        id: t.id,
        label: t.label,
        durationMs: t.durationMs,
        dueAt: t.dueAt,
        remainingMs: Math.max(0, t.dueAt - current),
      }))
  }

  function fireTimer(entry, delayedBySleep = false) {
    if (!timers.has(entry.id)) return
    timers.delete(entry.id)
    clearHandle(entry.handle)

    const reply = formatTimerDueReply({
      durationMs: entry.durationMs,
      label: entry.label,
      delayedBySleep,
    })
    const due = {
      id: entry.id,
      label: entry.label,
      durationMs: entry.durationMs,
      spoken: reply.spoken,
      emotion: reply.emotion,
      motion: reply.motion,
      delayedBySleep: Boolean(delayedBySleep),
    }

    // 始终发系统通知
    onNotify(due)

    // 静音模式或 AI 子进程当前不可用：只发通知与气泡
    if (isSilent() || !isWorkerReady()) {
      onBubbleFallback(due)
      return
    }

    if (isBusy()) {
      const queuedItem = {
        ...due,
        queuedAt: now(),
        fallbackHandle: null,
      }
      queuedItem.fallbackHandle = setTimeoutFn(() => {
        const idx = busyQueue.indexOf(queuedItem)
        if (idx === -1) return
        busyQueue.splice(idx, 1)
        onBubbleFallback(due)
      }, MAX_BUSY_QUEUE_MS)
      busyQueue.push(queuedItem)
      return
    }

    onSpeakDue(due)
  }

  function flushQueue() {
    if (busyQueue.length === 0) return
    if (isBusy()) return
    const item = busyQueue.shift()
    clearHandle(item.fallbackHandle)
    if (isSilent() || !isWorkerReady()) {
      onBubbleFallback(item)
      if (busyQueue.length > 0 && !isBusy()) flushQueue()
      return
    }
    onSpeakDue({
      id: item.id,
      label: item.label,
      durationMs: item.durationMs,
      spoken: item.spoken,
      emotion: item.emotion,
      motion: item.motion,
      delayedBySleep: item.delayedBySleep,
    })
  }

  /**
   * 处理来自 worker 的 timer-request 消息并严格复核。
   * @param {{ requestId?: string, op?: string, durationMs?: number, label?: string }} req
   */
  function handleRequest(req) {
    const requestId = req && typeof req.requestId === 'string' ? req.requestId : ''
    const op = req && typeof req.op === 'string' ? req.op : ''

    if (op === 'list') {
      return { requestId, ok: true, op: 'list', timers: listTimers() }
    }

    if (op === 'cancel') {
      const count = timers.size
      for (const entry of timers.values()) {
        clearHandle(entry.handle)
      }
      timers.clear()
      return { requestId, ok: true, op: 'cancel', cancelledCount: count, timers: [] }
    }

    if (op === 'set') {
      const durationMs = Math.floor(Number(req.durationMs))
      if (!Number.isFinite(durationMs) || durationMs < MIN_TIMER_MS) {
        return { requestId, ok: false, op: 'set', reason: 'too_short', message: '最短要十秒以上的倒计时' }
      }
      if (durationMs > MAX_TIMER_MS) {
        return { requestId, ok: false, op: 'set', reason: 'too_long', message: '最长只支持两小时内的倒计时' }
      }
      if (timers.size >= MAX_ACTIVE_TIMERS) {
        return { requestId, ok: false, op: 'set', reason: 'limit', message: '同时最多只能记五个倒计时' }
      }
      const rawLabel = typeof req.label === 'string' ? req.label : ''
      if (isSafetyBlocked(rawLabel)) {
        return { requestId, ok: false, op: 'set', reason: 'invalid_label', message: '提醒内容不符合安全要求' }
      }
      const label = sanitizeTimerLabel(rawLabel).slice(0, MAX_TIMER_LABEL_CHARS)
      const id = crypto.randomUUID()
      const dueAt = now() + durationMs
      const entry = { id, label, durationMs, dueAt, handle: null }
      entry.handle = setTimeoutFn(() => fireTimer(entry, false), durationMs)
      timers.set(id, entry)
      return {
        requestId,
        ok: true,
        op: 'set',
        timer: { id, label, durationMs, dueAt },
        timers: listTimers(),
      }
    }

    return { requestId, ok: false, op, reason: 'invalid_op', message: '不支持的倒计时操作' }
  }

  /**
   * 系统睡眠唤醒后立即补发所有已过点（或 0.5 秒内到点）的倒计时，并重排剩余未过点计时器。
   */
  function handleSystemResume() {
    const current = now()
    const overdue = []
    const remaining = []
    for (const entry of timers.values()) {
      if (entry.dueAt <= current + 500) {
        overdue.push(entry)
      } else {
        remaining.push(entry)
      }
    }
    for (const entry of overdue) {
      fireTimer(entry, true)
    }
    for (const entry of remaining) {
      clearHandle(entry.handle)
      const delayMs = Math.max(0, entry.dueAt - current)
      entry.handle = setTimeoutFn(() => fireTimer(entry, false), delayMs)
    }
    return overdue.length
  }

  function getActiveCount() {
    return timers.size
  }

  function dispose() {
    for (const entry of timers.values()) {
      clearHandle(entry.handle)
    }
    timers.clear()
    for (const item of busyQueue) {
      clearHandle(item.fallbackHandle)
    }
    busyQueue.length = 0
  }

  return {
    handleRequest,
    handleSystemResume,
    flushQueue,
    listTimers,
    getActiveCount,
    dispose,
  }
}

module.exports = {
  MAX_ACTIVE_TIMERS,
  MAX_BUSY_QUEUE_MS,
  createTimerManager,
}
