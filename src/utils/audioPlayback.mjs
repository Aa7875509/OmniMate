/**
 * Real-time WebAudio playback queue + AnalyserNode lip-sync viseme extractor.
 * Plays copied Int16 PCM16 chunks delivered from the local TTS utilityProcess.
 */
export function createAudioPlayback({ onSentenceStart, onIdle } = {}) {
  let audioCtx = null
  let analyser = null
  let timeBuf = null
  let freqBuf = null
  let activeSource = null
  let currentGeneration = 0
  let queue = []
  let playing = false
  let idleSuspendTimer = 0

  function cancelIdleSuspend() {
    if (idleSuspendTimer) {
      clearTimeout(idleSuspendTimer)
      idleSuspendTimer = 0
    }
  }

  function scheduleIdleSuspend() {
    cancelIdleSuspend()
    idleSuspendTimer = setTimeout(() => {
      idleSuspendTimer = 0
      if (!playing && !queue.length && audioCtx && audioCtx.state === 'running') {
        audioCtx.suspend().catch(() => {})
      }
    }, 2000)
  }

  function ensureContext() {
    cancelIdleSuspend()
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext
      if (!Ctor) return null
      audioCtx = new Ctor()
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.45
      analyser.connect(audioCtx.destination)
      timeBuf = new Float32Array(analyser.fftSize)
      freqBuf = new Uint8Array(analyser.frequencyBinCount)
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {})
    }
    return audioCtx
  }

  function decodePcm16(pcm16Bytes) {
    const u8 = pcm16Bytes instanceof Uint8Array ? pcm16Bytes : new Uint8Array(pcm16Bytes)
    const aligned = new Uint8Array(u8.byteLength)
    aligned.set(u8)
    const count = Math.floor(aligned.byteLength / 2)
    const i16 = new Int16Array(aligned.buffer, 0, count)
    const f32 = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      f32[i] = i16[i] / 32768
    }
    return f32
  }

  function playNext() {
    if (!queue.length) {
      playing = false
      activeSource = null
      scheduleIdleSuspend()
      if (onIdle) onIdle()
      return
    }
    const item = queue.shift()
    if (item.generation < currentGeneration) {
      playNext()
      return
    }
    const ctx = ensureContext()
    if (!ctx || !analyser) {
      playing = false
      if (onIdle) onIdle()
      return
    }
    const samples = decodePcm16(item.pcm16Bytes)
    if (!samples.length || !item.sampleRate) {
      playNext()
      return
    }

    const buffer = ctx.createBuffer(1, samples.length, item.sampleRate)
    buffer.getChannelData(0).set(samples)

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(analyser)
    activeSource = source
    playing = true

    if (onSentenceStart) {
      onSentenceStart({
        text: item.text,
        emotion: item.emotion,
        motion: item.motion,
        generation: item.generation,
      })
    }

    source.onended = () => {
      if (activeSource === source) {
        activeSource = null
      }
      if (item.generation >= currentGeneration) {
        playNext()
      }
    }
    source.start()
  }

  function enqueue(item) {
    if (!item || !item.pcm16Bytes) return
    cancelIdleSuspend()
    if (typeof item.generation === 'number') {
      if (item.generation < currentGeneration) return
      if (item.generation > currentGeneration) {
        currentGeneration = item.generation
      }
    }
    queue.push(item)
    if (!playing) {
      playNext()
    }
  }

  function stop(nextGeneration) {
    if (typeof nextGeneration === 'number' && nextGeneration > currentGeneration) {
      currentGeneration = nextGeneration
    }
    queue = []
    if (activeSource) {
      try {
        activeSource.onended = null
        activeSource.stop()
      } catch {
        // ignore if already stopped
      }
      activeSource = null
    }
    const wasPlaying = playing
    playing = false
    scheduleIdleSuspend()
    if (wasPlaying && onIdle) onIdle()
  }

  function sampleViseme() {
    if (!playing || !analyser || !timeBuf || !freqBuf) {
      return { speaking: false, rms: 0, viseme: 'closed' }
    }
    analyser.getFloatTimeDomainData(timeBuf)
    let sumSq = 0
    for (let i = 0; i < timeBuf.length; i++) {
      sumSq += timeBuf[i] * timeBuf[i]
    }
    const rms = Math.sqrt(sumSq / timeBuf.length)
    if (rms < 0.025) {
      return { speaking: true, rms, viseme: 'closed' }
    }

    analyser.getByteFrequencyData(freqBuf)
    let low = 0
    let mid = 0
    for (let i = 1; i < 8; i++) low += freqBuf[i]
    for (let i = 8; i < 24; i++) mid += freqBuf[i]
    const ratio = mid / Math.max(low, 1)

    let viseme = 'oh'
    if (rms > 0.145 || ratio > 0.65) {
      viseme = 'aa'
    } else if (rms < 0.068 || ratio < 0.34) {
      viseme = 'ou'
    }
    return { speaking: true, rms, viseme }
  }

  function dispose() {
    stop(currentGeneration + 1)
    cancelIdleSuspend()
    if (audioCtx) {
      audioCtx.close().catch(() => {})
      audioCtx = null
      analyser = null
    }
  }

  return {
    enqueue,
    stop,
    sampleViseme,
    isPlaying: () => playing,
    dispose,
  }
}
