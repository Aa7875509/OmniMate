const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')
const { resolveModelPaths, REQUIRED_RELATIVE_FILES, LLM_FILES } = require('./modelConfig')

test('resolveModelPaths 推荐档优先选 Qwen3-4B，缺 4B 时回退 1.7B', () => {
  const repoRoot = '/repo'
  const gateDir = path.join(repoRoot, 'models', 'gate-test')
  const makeExists = (present) => (p) => present.has(p)

  const allFiles = new Set(Object.values(REQUIRED_RELATIVE_FILES).map((r) => path.join(gateDir, r)))
  allFiles.add(path.join(gateDir, LLM_FILES.recommended))
  const rec = resolveModelPaths({
    envDir: null,
    repoRoot,
    totalMemBytes: 32 * 1024 ** 3,
    arch: 'arm64',
    existsSync: makeExists(allFiles),
  })
  assert.equal(rec.ok, true)
  assert.equal(rec.tier, 'recommended')
  assert.equal(rec.llmName, 'Qwen3-4B-Q4_K_M')
  assert.equal(rec.missing.length, 0)

  const only17b = new Set(Object.values(REQUIRED_RELATIVE_FILES).map((r) => path.join(gateDir, r)))
  only17b.add(path.join(gateDir, LLM_FILES.lowSpec))
  const fb = resolveModelPaths({
    envDir: null,
    repoRoot,
    totalMemBytes: 32 * 1024 ** 3,
    arch: 'arm64',
    existsSync: makeExists(only17b),
  })
  assert.equal(fb.ok, true)
  assert.equal(fb.llmName, 'Qwen3-1.7B-Q4_K_M')
})

test('resolveModelPaths 低配档优先 1.7B 且准确报告缺失文件与 envDir 优先级', () => {
  const envDir = '/custom/models'
  const present = new Set([path.join(envDir, REQUIRED_RELATIVE_FILES.vadModel)])
  const res = resolveModelPaths({
    envDir,
    repoRoot: '/repo',
    userDataDir: '/user',
    totalMemBytes: 8 * 1024 ** 3,
    arch: 'x64',
    existsSync: (p) => present.has(p),
  })
  assert.equal(res.modelDir, envDir)
  assert.equal(res.tier, 'low-spec')
  assert.equal(res.llmName, 'Qwen3-1.7B-Q4_K_M')
  assert.equal(res.ok, false)
  assert.ok(res.missing.includes(REQUIRED_RELATIVE_FILES.asrModel))
  assert.ok(res.missing.includes(LLM_FILES.lowSpec))
})

test('使用外部 API 时不要求本地大模型文件', () => {
  const envDir = '/custom/models'
  const present = new Set(Object.values(REQUIRED_RELATIVE_FILES).map((r) => path.join(envDir, r)))
  const options = { envDir, repoRoot: '/repo', existsSync: (p) => present.has(p) }
  assert.equal(resolveModelPaths(options).ok, false)
  assert.equal(resolveModelPaths({ ...options, requireLocalLlm: false }).ok, true)
})

test('resolveModelPaths 在仓库模型缺失时使用打包资源目录', () => {
  const resourcesDir = '/App/Contents/Resources'
  const packed = path.join(resourcesDir, 'models')
  const present = new Set(Object.values(REQUIRED_RELATIVE_FILES).map((r) => path.join(packed, r)))
  present.add(path.join(packed, LLM_FILES.recommended))
  const res = resolveModelPaths({
    envDir: null,
    repoRoot: '/App/Contents/Resources/app.asar',
    resourcesDir,
    totalMemBytes: 32 * 1024 ** 3,
    arch: 'arm64',
    existsSync: (p) => present.has(p),
  })
  assert.equal(res.modelDir, packed)
  assert.equal(res.ok, true)
})

test('resolveModelPaths customDir 拥有最高优先级且不静默回退', () => {
  const customDir = '/user-picked/models'
  const envDir = '/env/models'
  const present = new Set([path.join(envDir, REQUIRED_RELATIVE_FILES.vadModel)])
  const res = resolveModelPaths({
    customDir,
    envDir,
    repoRoot: '/repo',
    existsSync: (p) => present.has(p),
  })
  assert.equal(res.modelDir, customDir)
  assert.equal(res.ok, false)
  assert.ok(res.missing.includes(REQUIRED_RELATIVE_FILES.vadModel))
})
