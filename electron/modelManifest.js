const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { resolveModelPaths } = require('./modelConfig')

const STREAM_CHUNK_BYTES = 4 * 1024 * 1024

function formatByteSize(bytes) {
  const num = Number(bytes)
  if (!Number.isFinite(num) || num < 0) return '未知大小'
  if (num >= 1024 ** 3) return `${(num / 1024 ** 3).toFixed(2)} GB`
  if (num >= 1024 ** 2) return `${(num / 1024 ** 2).toFixed(1)} MB`
  if (num >= 1024) return `${(num / 1024).toFixed(1)} KB`
  return `${Math.round(num)} B`
}

function loadModelsManifest(repoRoot = path.resolve(__dirname, '..')) {
  const manifestPath = path.join(repoRoot, 'models-manifest.json')
  const raw = fs.readFileSync(manifestPath, 'utf8')
  const parsed = JSON.parse(raw)
  if (!parsed || !Array.isArray(parsed.models)) {
    throw new Error('models-manifest.json 格式无效')
  }
  return parsed
}

function writeJsonAtomic(filePath, obj) {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${crypto.randomBytes(6).toString('hex')}.tmp`)
  fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8')
  fs.renameSync(tmpPath, filePath)
}

function createModelStateStore({ rootDir }) {
  if (!rootDir || typeof rootDir !== 'string') {
    throw new TypeError('rootDir is required')
  }
  const filePath = path.join(rootDir, 'model-state.json')

  function load() {
    if (!fs.existsSync(filePath)) {
      return { customModelDir: null, sha256Cache: {} }
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      return {
        customModelDir:
          parsed && typeof parsed.customModelDir === 'string' && parsed.customModelDir.trim()
            ? parsed.customModelDir.trim()
            : null,
        sha256Cache:
          parsed && parsed.sha256Cache && typeof parsed.sha256Cache === 'object'
            ? { ...parsed.sha256Cache }
            : {},
      }
    } catch {
      return { customModelDir: null, sha256Cache: {} }
    }
  }

  function save(state) {
    writeJsonAtomic(filePath, {
      customModelDir: state.customModelDir || null,
      sha256Cache: state.sha256Cache || {},
    })
  }

  function setCustomModelDir(dir) {
    const state = load()
    state.customModelDir = typeof dir === 'string' && dir.trim() ? dir.trim() : null
    save(state)
    return state
  }

  function updateCacheEntries(entriesMap) {
    if (!entriesMap || typeof entriesMap !== 'object') return load()
    const state = load()
    state.sha256Cache = { ...state.sha256Cache, ...entriesMap }
    save(state)
    return state
  }

  function clearCache() {
    const state = load()
    state.sha256Cache = {}
    save(state)
    return state
  }

  return {
    filePath,
    load,
    save,
    setCustomModelDir,
    updateCacheEntries,
    clearCache,
  }
}

/**
 * Compute SHA256 asynchronously via 4MB streaming chunks so large GGUF weights never block main thread.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath, { highWaterMark: STREAM_CHUNK_BYTES })
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function selectManifestModels(manifest, llmName) {
  const models = Array.isArray(manifest.models) ? manifest.models : []
  const baseModels = models.filter((m) => m.role !== 'llm')
  const llmModels = models.filter((m) => m.role === 'llm')
  const targetId = String(llmName || '').includes('1.7B') ? 'qwen3-1.7b-q4' : 'qwen3-4b-q4'
  const selectedLlm = llmModels.find((m) => m.id === targetId) || llmModels[0] || null
  return selectedLlm ? [...baseModels, selectedLlm] : baseModels
}

/**
 * Verify required local model files against models-manifest.json (size + cached/streamed SHA256).
 * @param {object} [options]
 */
async function verifyLocalModels(options = {}) {
  const {
    repoRoot = path.resolve(__dirname, '..'),
    userDataDir = null,
    resourcesDir = null,
    envDir = process.env.OMNI_MODEL_DIR || null,
    customDir = null,
    requireLocalLlm = true,
    totalMemBytes,
    arch,
    forceRecheck = false,
    stateStore = null,
    manifest: injectedManifest = null,
  } = options

  const manifest = injectedManifest || loadModelsManifest(repoRoot)
  const resolved = resolveModelPaths({
    customDir,
    envDir,
    repoRoot,
    userDataDir,
    resourcesDir,
    totalMemBytes,
    arch,
    requireLocalLlm,
  })

  const state = stateStore ? stateStore.load() : { customModelDir: customDir || null, sha256Cache: {} }
  const existingCache = state.sha256Cache || {}
  const nextCacheUpdates = {}
  const selectedModels = selectManifestModels(manifest, resolved.llmName)

  const items = []
  const missingItems = []
  const corruptedItems = []
  const issues = []

  for (const model of selectedModels) {
    const isLlm = model.role === 'llm'
    const required = isLlm ? Boolean(requireLocalLlm) : true
    const files = Array.isArray(model.files) ? model.files : []

    for (const fileSpec of files) {
      const relativePath = String(fileSpec.relativePath || '')
      const fullPath = path.join(resolved.modelDir, relativePath)
      const expectedSizeBytes = Number.isFinite(fileSpec.sizeBytes) ? fileSpec.sizeBytes : null
      const expectedSha256 = typeof fileSpec.sha256 === 'string' && fileSpec.sha256 ? fileSpec.sha256.toLowerCase() : null

      const baseItem = {
        modelId: model.id,
        displayName: model.displayName,
        role: model.role,
        licenseName: model.licenseName,
        licenseUrl: model.licenseUrl,
        attribution: model.attribution || null,
        key: fileSpec.key,
        relativePath,
        kind: fileSpec.kind || 'file',
        required,
        expectedSizeBytes,
        expectedSizeLabel: expectedSizeBytes !== null ? formatByteSize(expectedSizeBytes) : '目录',
        expectedSha256,
        actualSizeBytes: null,
        actualSha256: null,
        fromCache: false,
        status: 'ok',
        reason: '',
      }

      if (baseItem.kind === 'dir') {
        let dirOk = false
        try {
          const stat = fs.statSync(fullPath)
          if (stat.isDirectory()) {
            const entries = fs.readdirSync(fullPath)
            dirOk = entries.length > 0
          }
        } catch {
          dirOk = false
        }
        if (!dirOk) {
          baseItem.status = 'missing'
          baseItem.reason = '缺少词典目录或目录为空'
        }
      } else {
        let stat = null
        try {
          stat = fs.statSync(fullPath)
          if (!stat.isFile()) stat = null
        } catch {
          stat = null
        }

        if (!stat) {
          baseItem.status = 'missing'
          baseItem.reason =
            expectedSizeBytes !== null ? `缺少文件（约 ${formatByteSize(expectedSizeBytes)}）` : '缺少文件'
        } else {
          baseItem.actualSizeBytes = stat.size
          if (expectedSizeBytes !== null && stat.size !== expectedSizeBytes) {
            baseItem.status = 'corrupted'
            baseItem.reason = `文件大小不匹配（可能下载不完整），预期 ${formatByteSize(expectedSizeBytes)}，实际 ${formatByteSize(stat.size)}`
          } else if (expectedSha256) {
            const cached = existingCache[fullPath]
            const mtimeFloor = Math.floor(stat.mtimeMs)
            let actualHash = null
            let fromCache = false

            if (
              !forceRecheck &&
              cached &&
              cached.size === stat.size &&
              Math.floor(Number(cached.mtimeMs)) === mtimeFloor &&
              typeof cached.sha256 === 'string' &&
              cached.sha256.length === 64
            ) {
              actualHash = cached.sha256.toLowerCase()
              fromCache = true
            } else {
              try {
                actualHash = (await computeFileSha256(fullPath)).toLowerCase()
                fromCache = false
              } catch {
                baseItem.status = 'corrupted'
                baseItem.reason = '读取模型文件失败，请检查文件权限或磁盘状态'
              }
            }

            if (actualHash) {
              baseItem.actualSha256 = actualHash
              baseItem.fromCache = fromCache
              if (actualHash === expectedSha256) {
                baseItem.status = 'ok'
                if (!fromCache) {
                  nextCacheUpdates[fullPath] = {
                    size: stat.size,
                    mtimeMs: stat.mtimeMs,
                    sha256: actualHash,
                    verifiedAt: Date.now(),
                  }
                }
              } else {
                baseItem.status = 'corrupted'
                baseItem.reason = '文件 SHA256 校验未通过（文件已损坏或被修改），请重新获取官方权重'
              }
            }
          }
        }
      }

      items.push(baseItem)
      if (required && baseItem.status !== 'ok') {
        issues.push(baseItem)
        if (baseItem.status === 'missing') missingItems.push(baseItem)
        else corruptedItems.push(baseItem)
      }
    }
  }

  if (stateStore && Object.keys(nextCacheUpdates).length > 0) {
    stateStore.updateCacheEntries(nextCacheUpdates)
  }

  return {
    ok: issues.length === 0,
    modelDir: resolved.modelDir,
    customModelDir: typeof customDir === 'string' && customDir.trim() ? customDir.trim() : null,
    tier: resolved.tier,
    llmName: resolved.llmName,
    requireLocalLlm: Boolean(requireLocalLlm),
    paths: resolved.paths,
    missing: issues.map((item) => item.relativePath),
    items,
    missingItems,
    corruptedItems,
    issues,
    openSourceNotices: Array.isArray(manifest.openSourceNotices) ? manifest.openSourceNotices : [],
    checkedAt: Date.now(),
  }
}

module.exports = {
  formatByteSize,
  loadModelsManifest,
  createModelStateStore,
  computeFileSha256,
  verifyLocalModels,
}
