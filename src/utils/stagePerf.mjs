export const ACTIVE_FRAME_INTERVAL_MS = 1000 / 30
export const IDLE_FRAME_INTERVAL_MS = 1000 / 18

/**
 * Compute target render interval in milliseconds for Mochi2DStage.
 * Returns null when the window/document is hidden so the render loop pauses completely.
 * @param {object} [state]
 * @returns {number | null}
 */
export function computeTargetFrameIntervalMs(state = {}) {
  if (!state.visible || state.documentHidden) {
    return null
  }
  if (
    state.isSpeaking ||
    state.hovered ||
    state.dragging ||
    state.pttActive ||
    state.hasParticles ||
    state.hopping ||
    state.wobbling ||
    state.blinking ||
    state.transitioning
  ) {
    return ACTIVE_FRAME_INTERVAL_MS
  }
  return IDLE_FRAME_INTERVAL_MS
}

/**
 * Test whether normalized sprite coordinates (u, v) hit an opaque pixel
 * in a precomputed downscaled alpha mask.
 * @param {{ width: number, height: number, alpha: Uint8Array | Uint8ClampedArray } | null | undefined} mask
 * @param {number} u
 * @param {number} v
 * @param {number} [radiusPx=2]
 * @param {number} [alphaThreshold=16]
 * @returns {boolean}
 */
export function sampleAlphaMask(mask, u, v, radiusPx = 2, alphaThreshold = 16) {
  if (
    !mask ||
    !mask.alpha ||
    !Number.isFinite(mask.width) ||
    !Number.isFinite(mask.height) ||
    mask.width <= 0 ||
    mask.height <= 0
  ) {
    return false
  }
  if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) {
    return false
  }
  const w = Math.floor(mask.width)
  const h = Math.floor(mask.height)
  const cx = Math.min(w - 1, Math.max(0, Math.floor(u * w)))
  const cy = Math.min(h - 1, Math.max(0, Math.floor(v * h)))
  const r = Math.max(0, Math.floor(radiusPx))
  const x0 = Math.max(0, cx - r)
  const y0 = Math.max(0, cy - r)
  const x1 = Math.min(w - 1, cx + r)
  const y1 = Math.min(h - 1, cy + r)

  for (let y = y0; y <= y1; y++) {
    const rowOffset = y * w
    for (let x = x0; x <= x1; x++) {
      if (mask.alpha[rowOffset + x] >= alphaThreshold) {
        return true
      }
    }
  }
  return false
}
