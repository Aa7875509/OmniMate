const fs = require('fs')
const os = require('os')
const path = require('path')

/** Kokoro-82M v1.1-zh 的 39 号女声：音调高、高频柔和，作为小糯米的固定声线。 */
const MOCHI_SPEAKER_ID = 39
/** 音高倍率：越大越细越幼，超过约 1.15 容易失真。通过提高播放采样率实现，不增加计算。 */
const PITCH_RATIO = 1.08
const BASE_SPEED = 1.21
// 多核机器用 6 线程缩短开口等待，核心较少时保持 4 线程
const TTS_THREADS = os.cpus().length >= 10 ? 6 : 4

/** 情绪只微调语速，保证始终像同一个人在说话。 */
const EMOTION_SPEED = Object.freeze({
  neutral: 1.21,
  happy: 1.25,
  surprised: 1.25,
  curious: 1.21,
  pout: 1.19,
  shy: 1.13,
  relaxed: 1.17,
  sad: 1.12,
  sleepy: 1.1,
})

/**
 * 补充读音，优先于模型自带词典。
 * 自带词典缺少叠词轻声与部分变调，会把「爸爸」读成近似「拜爸」、「嗯」读成「能」。
 */
const EXTRA_LEXICON = `爸爸 ㄅ ㄚ 4 ㄅ ㄚ 5
妈妈 ㄇ ㄚ 1 ㄇ ㄚ 5
鼓鼓掌 ㄍ ㄨ 2 ㄍ ㄨ 5 ㄓ ㄤ 3
鼓掌 ㄍ ㄨ 2 ㄓ ㄤ 3
嗯嗯 ㄣ 4 ㄣ 5
嗯 ㄣ 4
`

/**
 * 按情绪返回语速，未知情绪使用基准语速。
 * @param {string | null | undefined} emotion
 * @returns {number}
 */
function getSpeechSpeed(emotion) {
  return Object.hasOwn(EMOTION_SPEED, String(emotion)) ? EMOTION_SPEED[emotion] : BASE_SPEED
}

/**
 * 生成一句话的合成参数；先放慢再升调，最终语速不变。
 * @param {string} text
 * @param {string} [emotion]
 * @returns {{ text: string, sid: number, speed: number, enableExternalBuffer: false }}
 */
function buildSpeechRequest(text, emotion) {
  return {
    text,
    sid: MOCHI_SPEAKER_ID,
    speed: getSpeechSpeed(emotion) / PITCH_RATIO,
    // Electron 33 V8 Memory Cage 不允许外部缓冲区
    enableExternalBuffer: false,
  }
}

/**
 * 升调后的播放采样率。
 * @param {number} sampleRate
 * @returns {number}
 */
function getPlaybackSampleRate(sampleRate) {
  return Math.round(sampleRate * PITCH_RATIO)
}

/**
 * 写出补充词典。原生库无法读取 asar 内的文件，因此放到系统临时目录。
 * @param {string} [dir]
 * @returns {string | null} 写入失败时返回 null，仍可用自带词典发声
 */
function writeExtraLexicon(dir = os.tmpdir()) {
  try {
    const folder = fs.mkdtempSync(path.join(dir, 'omnimate-voice-'))
    const filePath = path.join(folder, 'lexicon-extra.txt')
    fs.writeFileSync(filePath, EXTRA_LEXICON, 'utf8')
    return filePath
  } catch {
    return null
  }
}

/**
 * 生成 sherpa-onnx OfflineTts 配置。
 * @param {Record<string, string>} paths
 * @param {string | null} extraLexicon
 * @returns {object}
 */
function buildTtsConfig(paths, extraLexicon = null) {
  return {
    model: {
      kokoro: {
        model: paths.ttsModel,
        voices: paths.ttsVoices,
        tokens: paths.ttsTokens,
        dataDir: paths.ttsDataDir,
        dictDir: paths.ttsDictDir,
        lexicon: [extraLexicon, paths.ttsLexiconEn, paths.ttsLexicon].filter(Boolean).join(','),
      },
      numThreads: TTS_THREADS,
      debug: 0,
      provider: 'cpu',
    },
    // 将数字、日期、电话转成中文读法，否则会被直接跳过
    ruleFsts: [paths.ttsPhoneFst, paths.ttsDateFst, paths.ttsNumberFst].join(','),
    maxNumSentences: 1,
  }
}

module.exports = {
  MOCHI_SPEAKER_ID,
  PITCH_RATIO,
  BASE_SPEED,
  EMOTION_SPEED,
  EXTRA_LEXICON,
  getSpeechSpeed,
  buildSpeechRequest,
  getPlaybackSampleRate,
  writeExtraLexicon,
  buildTtsConfig,
}
