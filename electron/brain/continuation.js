const { isIncompleteUtterance, mergeContinuationText } = require('./intent')

const DEFAULT_WAIT_MS = 800
const DEFAULT_MAX_MERGES = 2

/**
 * 语音续听控制器（仅用于 VAD 持续监听）：
 * 当识别结果以犹豫/连接词结尾时挂起 800ms；期间检出新语音则暂缓超时，说完合并，最多拼 2 次。
 * @param {object} [options]
 * @param {number} [options.waitMs]
 * @param {number} [options.maxMerges]
 * @param {(fn: () => void, ms: number) => any} [options.setTimeoutFn]
 * @param {(handle: any) => void} [options.clearTimeoutFn]
 * @param {(mergedText: string, meta: { generation: number, mergeCount: number }) => void} options.onCommit
 */
function createContinuationController(options) {
  const waitMs = typeof options.waitMs === 'number' ? options.waitMs : DEFAULT_WAIT_MS
  const maxMerges = typeof options.maxMerges === 'number' ? options.maxMerges : DEFAULT_MAX_MERGES
  const setTimeoutFn = typeof options.setTimeoutFn === 'function' ? options.setTimeoutFn : setTimeout
  const clearTimeoutFn = typeof options.clearTimeoutFn === 'function' ? options.clearTimeoutFn : clearTimeout
  const onCommit = typeof options.onCommit === 'function' ? options.onCommit : () => {}

  let pendingText = ''
  let pendingGen = 0
  let mergeCount = 0
  let speechActive = false
  let timer = null

  function clearTimer() {
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
  }

  function flushNow() {
    clearTimer()
    if (!pendingText) return
    const text = pendingText
    const gen = pendingGen
    const count = mergeCount
    pendingText = ''
    mergeCount = 0
    speechActive = false
    onCommit(text, { generation: gen, mergeCount: count })
  }

  function scheduleFlush() {
    clearTimer()
    if (!pendingText || speechActive) return
    timer = setTimeoutFn(() => {
      timer = null
      flushNow()
    }, waitMs)
  }

  function submitTranscript(rawText, generation) {
    const text = String(rawText || '').trim()
    if (!text) return false

    if (pendingText && pendingGen === generation) {
      pendingText = mergeContinuationText(pendingText, text)
      mergeCount += 1
      speechActive = false
      if (isIncompleteUtterance(pendingText) && mergeCount < maxMerges) {
        scheduleFlush()
        return true
      }
      flushNow()
      return false
    }

    // 新代次先清空旧挂起文本
    if (pendingText) reset()

    if (isIncompleteUtterance(text) && maxMerges > 0) {
      pendingText = text
      pendingGen = generation
      mergeCount = 0
      speechActive = false
      scheduleFlush()
      return true
    }

    onCommit(text, { generation, mergeCount: 0 })
    return false
  }

  function notifySpeechActive(active) {
    if (!pendingText) return
    speechActive = Boolean(active)
    if (speechActive) {
      clearTimer()
    } else {
      scheduleFlush()
    }
  }

  function hasPending() {
    return Boolean(pendingText)
  }

  function reset() {
    clearTimer()
    pendingText = ''
    pendingGen = 0
    mergeCount = 0
    speechActive = false
  }

  return {
    submitTranscript,
    notifySpeechActive,
    hasPending,
    flushNow,
    reset,
  }
}

module.exports = {
  DEFAULT_WAIT_MS,
  DEFAULT_MAX_MERGES,
  createContinuationController,
}
