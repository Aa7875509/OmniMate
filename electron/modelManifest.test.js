const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  formatByteSize,
  loadModelsManifest,
  createModelStateStore,
  computeFileSha256,
  verifyLocalModels,
} = require('./modelManifest')

function makeTempDir(prefix = 'om-manifest-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function sha256Of(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

test('models-manifest.json 合规完整、包含 SenseVoiceSmall §2.2 署名且无禁用模型', () => {
  const repoRoot = path.resolve(__dirname, '..')
  const manifest = loadModelsManifest(repoRoot)
  assert.equal(manifest.manifestVersion, 1)

  const roles = new Set(manifest.models.map((m) => m.role))
  assert.ok(roles.has('vad'))
  assert.ok(roles.has('asr'))
  assert.ok(roles.has('tts'))
  assert.ok(roles.has('llm'))

  const rawJson = JSON.stringify(manifest)
  assert.ok(rawJson.includes('SenseVoiceSmall by FunAudioLLM / FunASR, Alibaba Group'))
  assert.ok(rawJson.includes('https://github.com/FunAudioLLM/SenseVoice/blob/main/MODEL_LICENSE.md'))

  for (const banned of ['ChatTTS', 'F5-TTS', 'Fish-Speech', 'XTTS', 'Qwen2.5-3B', 'Qwen2.5-VL-3B']) {
    assert.equal(rawJson.toLowerCase().includes(banned.toLowerCase()), false, `不得包含禁用模型 ${banned}`)
  }

  assert.equal(formatByteSize(512), '512 B')
  assert.equal(formatByteSize(2048), '2.0 KB')
  assert.equal(formatByteSize(5 * 1024 * 1024), '5.0 MB')
  assert.equal(formatByteSize(2 * 1024 ** 3), '2.00 GB')
})

test('verifyLocalModels 覆盖缺失引导、SHA256 缓存命中、损坏拦截与 D19 外部 API 跳过 LLM (AC-02)', async () => {
  const dir = makeTempDir()
  const stateDir = makeTempDir('om-mstate-')
  try {
    const vadContent = Buffer.from('vad-bytes-0001')
    const asrContent = Buffer.from('asr-bytes-0002')
    const llmContent = Buffer.from('llm-bytes-0003')

    const testManifest = {
      manifestVersion: 1,
      models: [
        {
          id: 'silero-vad',
          displayName: 'VAD',
          role: 'vad',
          licenseName: 'MIT',
          licenseUrl: 'https://example.com/mit',
          files: [{ key: 'vadModel', relativePath: 'silero_vad.onnx', kind: 'file', sizeBytes: vadContent.length, sha256: sha256Of(vadContent) }],
        },
        {
          id: 'asr-test',
          displayName: 'ASR',
          role: 'asr',
          licenseName: 'FunASR',
          licenseUrl: 'https://example.com/funasr',
          files: [{ key: 'asrModel', relativePath: 'asr.onnx', kind: 'file', sizeBytes: asrContent.length, sha256: sha256Of(asrContent) }],
        },
        {
          id: 'tts-dict',
          displayName: 'TTS Dict',
          role: 'tts',
          licenseName: 'MIT',
          licenseUrl: 'https://example.com/mit',
          files: [{ key: 'ttsDictDir', relativePath: 'dict', kind: 'dir', sizeBytes: null, sha256: null }],
        },
        {
          id: 'qwen3-4b-q4',
          displayName: 'LLM 4B',
          role: 'llm',
          licenseName: 'Apache-2.0',
          licenseUrl: 'https://example.com/apache',
          files: [{ key: 'llmModel', relativePath: 'Qwen3-4B-Q4_K_M.gguf', kind: 'file', sizeBytes: llmContent.length, sha256: sha256Of(llmContent) }],
        },
      ],
      openSourceNotices: [{ highlight: true, name: 'SenseVoiceSmall', attribution: 'SenseVoiceSmall by FunAudioLLM / FunASR, Alibaba Group' }],
    }

    const stateStore = createModelStateStore({ rootDir: stateDir })

    // 1. Empty dir -> all missing
    const emptyRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
    })
    assert.equal(emptyRes.ok, false)
    assert.equal(emptyRes.missingItems.length, 4)
    assert.equal(emptyRes.corruptedItems.length, 0)
    assert.ok(emptyRes.missingItems[0].reason.includes('缺少文件'))

    // 2. Write VAD, ASR, dict (no LLM yet) -> fail when local LLM required, pass under D19 external API
    fs.writeFileSync(path.join(dir, 'silero_vad.onnx'), vadContent)
    fs.writeFileSync(path.join(dir, 'asr.onnx'), asrContent)
    fs.mkdirSync(path.join(dir, 'dict'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'dict', 'vocab.txt'), 'hi')

    const noLlmLocal = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
    })
    assert.equal(noLlmLocal.ok, false)
    assert.equal(noLlmLocal.missingItems.length, 1)
    assert.equal(noLlmLocal.missingItems[0].role, 'llm')

    const apiModeRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: false,
    })
    assert.equal(apiModeRes.ok, true)
    assert.equal(apiModeRes.issues.length, 0)

    // 3. Add LLM file -> first pass computes SHA256 (fromCache: false), second hits cache (fromCache: true)
    const llmPath = path.join(dir, 'Qwen3-4B-Q4_K_M.gguf')
    fs.writeFileSync(llmPath, llmContent)

    const coldRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
    })
    assert.equal(coldRes.ok, true)
    const coldLlm = coldRes.items.find((i) => i.key === 'llmModel')
    assert.equal(coldLlm.fromCache, false)

    const warmRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
    })
    assert.equal(warmRes.ok, true)
    assert.equal(warmRes.items.every((i) => i.kind !== 'file' || i.fromCache === true), true)

    // 4. forceRecheck bypasses cache
    const forcedRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
      forceRecheck: true,
    })
    assert.equal(forcedRes.ok, true)
    assert.equal(forcedRes.items.every((i) => i.kind !== 'file' || i.fromCache === false), true)

    // 5. Same-size 1-byte corruption caught on forceRecheck
    const tamperedSameSize = Buffer.from(llmContent)
    tamperedSameSize[0] ^= 0x01
    fs.writeFileSync(llmPath, tamperedSameSize)
    const badHashRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
      forceRecheck: true,
    })
    assert.equal(badHashRes.ok, false)
    assert.equal(badHashRes.corruptedItems.length, 1)
    assert.ok(badHashRes.corruptedItems[0].reason.includes('SHA256'))

    // 6. Wrong size caught immediately as corrupted
    fs.writeFileSync(llmPath, Buffer.from('short'))
    const badSizeRes = await verifyLocalModels({
      customDir: dir,
      manifest: testManifest,
      stateStore,
      requireLocalLlm: true,
    })
    assert.equal(badSizeRes.ok, false)
    assert.equal(badSizeRes.corruptedItems.length, 1)
    assert.ok(badSizeRes.corruptedItems[0].reason.includes('大小不匹配'))

    // 7. State store persists customModelDir across reload
    stateStore.setCustomModelDir(dir)
    const reloaded = createModelStateStore({ rootDir: stateDir }).load()
    assert.equal(reloaded.customModelDir, dir)
    assert.ok(Object.keys(reloaded.sha256Cache).length >= 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(stateDir, { recursive: true, force: true })
  }
})

test('本地存在 gate-test 权重时实算 SHA256 与 models-manifest.json 一致', async () => {
  const repoRoot = path.resolve(__dirname, '..')
  const manifest = loadModelsManifest(repoRoot)
  const sampleTargets = [
    'silero_vad.onnx',
    'kokoro-multi-lang-v1_1/tokens.txt',
  ]
  for (const rel of sampleTargets) {
    const full = path.join(repoRoot, 'models', 'gate-test', rel)
    if (!fs.existsSync(full)) continue
    let spec = null
    for (const m of manifest.models) {
      spec = m.files.find((f) => f.relativePath === rel)
      if (spec) break
    }
    assert.ok(spec, `manifest 应包含 ${rel}`)
    const stat = fs.statSync(full)
    assert.equal(stat.size, spec.sizeBytes)
    assert.equal(await computeFileSha256(full), spec.sha256)
  }
})
