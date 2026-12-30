const MIN_PTT_DURATION_MS = 300
const MAX_PTT_DURATION_MS = 25000
const BOSS_KEY_ACCELERATOR = 'CommandOrControl+Shift+H'

const MODIFIER_MAP = {
  option: 'Alt',
  alt: 'Alt',
  cmdorctrl: 'CommandOrControl',
  commandorcontrol: 'CommandOrControl',
  ctrl: 'Control',
  control: 'Control',
  shift: 'Shift',
}

const KEY_MAP = {
  space: 'Space',
  spacebar: 'Space',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  tab: 'Tab',
  enter: 'Enter',
  return: 'Return',
  backspace: 'Backspace',
  delete: 'Delete',
  esc: 'Escape',
  escape: 'Escape',
}

/**
 * Normalize a user-facing hotkey string (e.g. "Option+Space", "Ctrl+Shift+Space")
 * into a valid Electron globalShortcut accelerator. Requires at least one modifier
 * and exactly one primary key. Returns null when invalid.
 * @param {unknown} raw
 * @param {string} [platform]
 * @returns {string | null}
 */
function normalizeAccelerator(raw, platform = process.platform) {
  if (typeof raw !== 'string') return null
  const parts = raw
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length < 2) return null

  const modifiers = []
  const seenMods = new Set()
  const keys = []

  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'cmd' || lower === 'command' || lower === 'super' || lower === 'meta') {
      const mapped = platform === 'darwin' ? 'Command' : 'Super'
      if (!seenMods.has(mapped)) {
        seenMods.add(mapped)
        modifiers.push(mapped)
      }
      continue
    }
    if (MODIFIER_MAP[lower]) {
      const mapped = MODIFIER_MAP[lower]
      if (!seenMods.has(mapped)) {
        seenMods.add(mapped)
        modifiers.push(mapped)
      }
      continue
    }
    if (KEY_MAP[lower]) {
      keys.push(KEY_MAP[lower])
      continue
    }
    if (/^[a-z]$/i.test(part)) {
      keys.push(part.toUpperCase())
      continue
    }
    if (/^[0-9]$/.test(part)) {
      keys.push(part)
      continue
    }
    if (/^f([1-9]|1[0-2])$/i.test(part)) {
      keys.push(part.toUpperCase())
      continue
    }
    return null
  }

  if (modifiers.length < 1 || keys.length !== 1) {
    return null
  }
  return [...modifiers, keys[0]].join('+')
}

/**
 * Push-to-talk state controller with short-press discard (<300ms) and max-duration cap (25s).
 * @param {object} [options]
 */
function createPttController(options = {}) {
  const {
    minDurationMs = MIN_PTT_DURATION_MS,
    maxDurationMs = MAX_PTT_DURATION_MS,
    now = () => Date.now(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    onStart,
    onCommit,
    onDiscard,
    onCancel,
  } = options

  let active = false
  let startedAt = 0
  let mode = null
  let maxTimer = null

  function clearMaxTimer() {
    if (maxTimer !== null && maxTimer !== undefined) {
      clearTimeoutFn(maxTimer)
      maxTimer = null
    }
  }

  function start({ mode: nextMode = 'hold' } = {}) {
    if (active) {
      return { ok: true, alreadyActive: true, mode, startedAt }
    }
    active = true
    startedAt = now()
    mode = nextMode
    clearMaxTimer()
    if (maxDurationMs > 0) {
      maxTimer = setTimeoutFn(() => {
        if (!active) return
        const durationMs = Math.max(0, now() - startedAt)
        active = false
        startedAt = 0
        mode = null
        maxTimer = null
        if (typeof onCommit === 'function') {
          onCommit({ reason: 'max-duration', durationMs })
        }
      }, maxDurationMs)
    }
    if (typeof onStart === 'function') {
      onStart({ mode, startedAt })
    }
    return { ok: true, alreadyActive: false, mode, startedAt }
  }

  function stop() {
    if (!active) {
      return { ok: false, active: false }
    }
    clearMaxTimer()
    const durationMs = Math.max(0, now() - startedAt)
    active = false
    startedAt = 0
    mode = null

    if (durationMs < minDurationMs) {
      if (typeof onDiscard === 'function') {
        onDiscard({ reason: 'too-short', durationMs })
      }
      return { ok: true, action: 'discard', reason: 'too-short', durationMs }
    }
    if (typeof onCommit === 'function') {
      onCommit({ reason: 'released', durationMs })
    }
    return { ok: true, action: 'commit', reason: 'released', durationMs }
  }

  function toggleFromGlobalShortcut() {
    if (!active) {
      return start({ mode: 'toggle' })
    }
    return stop()
  }

  function cancel(reason = 'cancelled') {
    if (!active) return { ok: false, active: false }
    clearMaxTimer()
    active = false
    startedAt = 0
    mode = null
    if (typeof onCancel === 'function') {
      onCancel({ reason })
    }
    return { ok: true, action: 'cancel', reason }
  }

  return {
    start,
    stop,
    toggleFromGlobalShortcut,
    cancel,
    isActive: () => active,
    getState: () => ({ active, startedAt, mode }),
    dispose() {
      clearMaxTimer()
      active = false
      startedAt = 0
      mode = null
    },
  }
}

module.exports = {
  MIN_PTT_DURATION_MS,
  MAX_PTT_DURATION_MS,
  BOSS_KEY_ACCELERATOR,
  normalizeAccelerator,
  createPttController,
}
