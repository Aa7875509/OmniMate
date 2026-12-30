export const EXPRESSION_PROFILES = {
  neutral: {
    tilt: 0,
    dipY: 0,
    breathRate: 1.0,
    hopAmp: 0,
    wobbleAmp: 0,
    ahogeImpulse: 3.0,
    duration: 0.24,
  },
  happy: {
    tilt: -0.025,
    dipY: -3,
    breathRate: 1.12,
    hopAmp: 8,
    wobbleAmp: 0,
    ahogeImpulse: 6.5,
    duration: 0.24,
  },
  shy: {
    tilt: 0.085,
    dipY: 4,
    breathRate: 1.0,
    hopAmp: 0,
    wobbleAmp: 0.04,
    ahogeImpulse: 4.0,
    duration: 0.28,
  },
  curious: {
    tilt: -0.105,
    dipY: 0,
    breathRate: 1.0,
    hopAmp: 0,
    wobbleAmp: 0,
    ahogeImpulse: -5.5,
    duration: 0.26,
  },
  pout: {
    tilt: 0.075,
    dipY: 2,
    breathRate: 1.0,
    hopAmp: 0,
    wobbleAmp: 0.055,
    ahogeImpulse: -6.5,
    duration: 0.25,
  },
  sad: {
    tilt: 0.055,
    dipY: 6,
    breathRate: 0.85,
    hopAmp: 0,
    wobbleAmp: 0,
    ahogeImpulse: -3.0,
    duration: 0.32,
  },
  surprised: {
    tilt: -0.02,
    dipY: -4,
    breathRate: 1.18,
    hopAmp: 9,
    wobbleAmp: 0,
    ahogeImpulse: 9.5,
    duration: 0.19,
  },
  sleepy: {
    tilt: 0.06,
    dipY: 5,
    breathRate: 0.72,
    hopAmp: 0,
    wobbleAmp: 0,
    ahogeImpulse: -2.0,
    duration: 0.34,
  },
  relaxed: {
    tilt: -0.03,
    dipY: 1,
    breathRate: 0.86,
    hopAmp: 0,
    wobbleAmp: 0,
    ahogeImpulse: 3.5,
    duration: 0.30,
  },
}

function clamp01(value) {
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

export function easeInOutCubic(t) {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

export function shouldUseBlinkBridge(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return false
  return true
}

export function evaluateExpressionTransition(rawProgress, useBlinkBridge) {
  const t = clamp01(rawProgress)
  if (!useBlinkBridge) {
    return {
      faceAlpha: easeInOutCubic(t),
      blinkOverlay: 0,
    }
  }

  // Eyelids glide closed [0.00 -> 0.36], hold 100% closed [0.36 -> 0.52], glide open [0.52 -> 1.00]
  let blinkOverlay = 0
  if (t < 0.36) {
    blinkOverlay = easeInOutCubic(t / 0.36)
  } else if (t <= 0.52) {
    blinkOverlay = 1
  } else {
    blinkOverlay = 1 - easeInOutCubic((t - 0.52) / 0.48)
  }

  // Strict closed-eyelid swap at peak t=0.44: NEVER draws two semi-transparent faces on any frame!
  const faceAlpha = t < 0.44 ? 0 : 1

  return {
    faceAlpha,
    blinkOverlay: clamp01(blinkOverlay),
  }
}

export function createTransitionState(initialId = 'neutral') {
  const id = EXPRESSION_PROFILES[initialId] ? initialId : 'neutral'
  return {
    from: id,
    to: id,
    progress: 1,
    duration: EXPRESSION_PROFILES[id].duration,
    useBlinkBridge: false,
  }
}

export function beginTransition(tr, nextId) {
  if (!tr || !EXPRESSION_PROFILES[nextId] || nextId === tr.to) return tr
  const midFlight = tr.progress > 0 && tr.progress < 1
  const nextFrom = midFlight ? (tr.progress >= 0.5 ? tr.to : tr.from) : tr.to
  tr.from = nextFrom
  tr.to = nextId
  tr.progress = 0
  tr.duration = EXPRESSION_PROFILES[nextId].duration
  tr.useBlinkBridge = shouldUseBlinkBridge(nextFrom, nextId)
  return tr
}

export function stepTransition(tr, dt) {
  if (!tr) return { faceAlpha: 1, blinkOverlay: 0 }
  if (tr.progress < 1) {
    const safeDuration = Math.max(tr.duration || 0.24, 0.001)
    tr.progress += Math.max(0, dt) / safeDuration
    if (tr.progress >= 1) {
      tr.from = tr.to
      tr.progress = 1
      tr.useBlinkBridge = false
    }
  }
  return evaluateExpressionTransition(tr.progress, tr.useBlinkBridge)
}
