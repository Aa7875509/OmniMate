/**
 * Decide whether the frameless pet window should ignore mouse events (click-through).
 * Always stays interactive during adoption, dragging, or while an input/modal is open.
 * @param {{ adopted?: boolean, dragging?: boolean, modalOpen?: boolean, ignoreRequested?: boolean }} state
 * @returns {boolean}
 */
function computeShouldIgnoreMouse(state = {}) {
  return Boolean(state.adopted && !state.dragging && !state.modalOpen && state.ignoreRequested)
}

/**
 * Stateful click-through guard with deduplicated apply notifications.
 * @param {{ adopted?: boolean, onApply?: (ignore: boolean) => void }} [options]
 */
function createClickThroughController({ adopted = false, onApply } = {}) {
  const state = {
    adopted: Boolean(adopted),
    dragging: false,
    modalOpen: false,
    ignoreRequested: false,
  }
  /** @type {boolean | null} */
  let lastApplied = null

  function apply(force = false) {
    const next = computeShouldIgnoreMouse(state)
    if (!force && lastApplied === next) return next
    lastApplied = next
    if (typeof onApply === 'function') {
      onApply(next)
    }
    return next
  }

  return {
    setAdopted(value) {
      state.adopted = Boolean(value)
      return apply()
    },
    setDragging(value) {
      state.dragging = Boolean(value)
      return apply()
    },
    setModalOpen(value) {
      state.modalOpen = Boolean(value)
      return apply()
    },
    setIgnoreRequested(value) {
      state.ignoreRequested = Boolean(value)
      return apply()
    },
    forceSync() {
      return apply(true)
    },
    getState() {
      return {
        ...state,
        effectiveIgnore: computeShouldIgnoreMouse(state),
      }
    },
  }
}

module.exports = {
  computeShouldIgnoreMouse,
  createClickThroughController,
}
