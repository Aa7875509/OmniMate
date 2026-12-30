const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { STAGE_EXPRESSIONS } = require('./dialogueGuard')
const { REQUIRED_RELATIVE_FILES } = require('./modelConfig')
const { loadModelsManifest } = require('./modelManifest')
const {
  BASE_SPEED,
  PITCH_RATIO,
  buildSpeechRequest,
  getPlaybackSampleRate,
  EMOTION_SPEED,
  EXTRA_LEXICON,
  buildTtsConfig,
  getSpeechSpeed,
  writeExtraLexicon,
} = require('./voiceProfile')

test('每种舞台情绪都有温和语速，未知情绪回退基准值', () => {
  for (const emotion of STAGE_EXPRESSIONS) {
    assert.ok(EMOTION_SPEED[emotion] >= 1 && EMOTION_SPEED[emotion] <= 1.25, emotion)
  }
  assert.ok(getSpeechSpeed('sleepy') < getSpeechSpeed('happy'))
  assert.equal(getSpeechSpeed('unknown'), BASE_SPEED)
  assert.equal(getSpeechSpeed('toString'), BASE_SPEED)
  assert.equal(getSpeechSpeed(null), BASE_SPEED)
})

test('升调后最终语速保持不变', () => {
  const req = buildSpeechRequest('你好', 'happy')
  assert.ok(Math.abs(req.speed * PITCH_RATIO - EMOTION_SPEED.happy) < 1e-9)
  assert.equal(req.enableExternalBuffer, false)
  assert.equal(getPlaybackSampleRate(24000), Math.round(24000 * PITCH_RATIO))
})

test('补充词典优先于自带词典，写入失败时仍能生成配置', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'om-voice-test-'))
  try {
    const extra = writeExtraLexicon(dir)
    assert.equal(fs.readFileSync(extra, 'utf8'), EXTRA_LEXICON)
    const paths = { ttsLexiconEn: '/en.txt', ttsLexicon: '/zh.txt' }
    assert.equal(buildTtsConfig(paths, extra).model.kokoro.lexicon, `${extra},/en.txt,/zh.txt`)
    assert.equal(writeExtraLexicon(path.join(dir, 'missing')), null)
    assert.equal(buildTtsConfig(paths, null).model.kokoro.lexicon, '/en.txt,/zh.txt')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('语音模型清单与运行时必需文件一致', () => {
  const tts = loadModelsManifest().models.filter((m) => m.role === 'tts')
  const listed = Object.fromEntries(tts.flatMap((m) => m.files).map((f) => [f.key, path.normalize(f.relativePath)]))
  const required = Object.fromEntries(Object.entries(REQUIRED_RELATIVE_FILES).filter(([key]) => key.startsWith('tts')))
  assert.deepEqual(listed, required)
})
