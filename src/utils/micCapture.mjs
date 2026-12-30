/**
 * Sandbox-safe 16kHz mono PCM16 microphone streamer with half-duplex pause.
 * Uses AudioWorklet (inline Blob) when allowed, falling back to ScriptProcessorNode.
 */
const TARGET_RATE = 16000
const CHUNK_SAMPLES = 512

const WORKLET_CODE = `
class OmniMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.paused = false;
    this.port.onmessage = (e) => {
      if (e.data && typeof e.data.paused === 'boolean') {
        this.paused = e.data.paused;
      }
    };
  }
  process(inputs) {
    if (this.paused) return true;
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      this.port.postMessage(ch);
    }
    return true;
  }
}
registerProcessor('omni-mic-processor', OmniMicProcessor);
`

export function createMicCapture({ onChunk } = {}) {
  let stream = null
  let audioCtx = null
  let source = null
  let node = null
  let sinkGain = null
  let workletUrl = null
  let paused = false
  let running = false
  let carry = []

  function pushAndEmit(inputFloat32, srcRate) {
    if (paused || !running || !onChunk) return
    const ratio = srcRate / TARGET_RATE
    const outLen = Math.floor(inputFloat32.length / ratio)
    for (let i = 0; i < outLen; i++) {
      const idx = Math.floor(i * ratio)
      const s = Math.max(-1, Math.min(1, inputFloat32[idx]))
      carry.push(s < 0 ? Math.round(s * 32768) : Math.round(s * 32767))
    }

    while (carry.length >= CHUNK_SAMPLES) {
      const batch = carry.splice(0, CHUNK_SAMPLES)
      const i16 = Int16Array.from(batch)
      onChunk(new Uint8Array(i16.buffer))
    }
  }

  async function start() {
    if (running) return { ok: true }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, reason: 'unavailable' }
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      })
    } catch (err) {
      return { ok: false, reason: err && err.name ? err.name : 'denied' }
    }

    const Ctor = window.AudioContext || window.webkitAudioContext
    audioCtx = new Ctor()
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {})
    }
    source = audioCtx.createMediaStreamSource(stream)
    sinkGain = audioCtx.createGain()
    sinkGain.gain.value = 0
    sinkGain.connect(audioCtx.destination)

    let usedWorklet = false
    if (audioCtx.audioWorklet) {
      try {
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' })
        workletUrl = URL.createObjectURL(blob)
        await audioCtx.audioWorklet.addModule(workletUrl)
        const wNode = new AudioWorkletNode(audioCtx, 'omni-mic-processor')
        wNode.port.onmessage = (ev) => {
          if (ev.data) pushAndEmit(ev.data, audioCtx.sampleRate)
        }
        source.connect(wNode)
        wNode.connect(sinkGain)
        node = wNode
        if (paused) {
          wNode.port.postMessage({ paused: true })
          audioCtx.suspend().catch(() => {})
        }
        usedWorklet = true
      } catch {
        if (workletUrl) {
          URL.revokeObjectURL(workletUrl)
          workletUrl = null
        }
      }
    }

    if (!usedWorklet) {
      const spNode = audioCtx.createScriptProcessor(2048, 1, 1)
      spNode.onaudioprocess = (ev) => {
        const ch = ev.inputBuffer.getChannelData(0)
        pushAndEmit(ch, audioCtx.sampleRate)
      }
      source.connect(spNode)
      spNode.connect(sinkGain)
      node = spNode
    }

    running = true
    return { ok: true, mode: usedWorklet ? 'worklet' : 'script-processor' }
  }

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused)
    if (paused) {
      carry = []
    }
    if (node && node.port && typeof node.port.postMessage === 'function') {
      node.port.postMessage({ paused })
    }
    if (audioCtx) {
      if (paused && audioCtx.state === 'running') {
        audioCtx.suspend().catch(() => {})
      } else if (!paused && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {})
      }
    }
  }

  function stop() {
    running = false
    paused = false
    carry = []
    if (node) {
      try {
        node.disconnect()
      } catch {
        // ignore
      }
      node = null
    }
    if (source) {
      try {
        source.disconnect()
      } catch {
        // ignore
      }
      source = null
    }
    if (sinkGain) {
      try {
        sinkGain.disconnect()
      } catch {
        // ignore
      }
      sinkGain = null
    }
    if (workletUrl) {
      URL.revokeObjectURL(workletUrl)
      workletUrl = null
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop()
      stream = null
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {})
      audioCtx = null
    }
  }

  return {
    start,
    setPaused,
    stop,
    isRunning: () => running,
  }
}
