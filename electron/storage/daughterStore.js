const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { isSafetyBlocked, normalizeForSafety } = require('../dialogueGuard')

const DEFAULT_DAUGHTER_NAME = '小糯米'
const DEFAULT_OWNER_TITLE = '爸爸'
const ALLOWED_INPUT_MODES = ['vad', 'ptt', 'muted']
const DAUGHTER_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/
const DISALLOWED_RELATION_RE = /(情人|恋人|爱人|宝贝老婆|主人大人|性奴)/i

function getDefaultHotkey(platform = process.platform) {
  return platform === 'darwin' ? 'Option+Space' : 'Ctrl+Space'
}

function countChars(str) {
  return Array.from(String(str || '')).length
}

/**
 * Validate daughter name or owner title against length, charset, and minor-safety rules.
 * @param {unknown} raw
 * @param {{ label: string, min?: number, max?: number }} opts
 */
function validateNameField(raw, { label, min = 1, max = 12 }) {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  const len = countChars(trimmed)
  if (len < min) {
    return { ok: false, message: `请输入${label}` }
  }
  if (len > max) {
    return { ok: false, message: `${label}请控制在 ${max} 个字以内呀` }
  }
  if (!/[\u4e00-\u9fa5a-zA-Z0-9]/.test(trimmed)) {
    return { ok: false, message: `${label}不能只用符号或空格哦` }
  }
  const normalized = normalizeForSafety(trimmed)
  if (isSafetyBlocked(trimmed) || DISALLOWED_RELATION_RE.test(trimmed) || DISALLOWED_RELATION_RE.test(normalized)) {
    return { ok: false, message: '换一个更温暖健康的名字或称呼吧' }
  }
  return { ok: true, value: trimmed }
}

function validateAdoptionPayload(payload = {}, platform = process.platform) {
  const src = payload && typeof payload === 'object' ? payload : {}
  const nameRes = validateNameField(src.name, { label: '女儿名字', min: 1, max: 12 })
  if (!nameRes.ok) {
    return { ok: false, field: 'name', message: nameRes.message }
  }
  const ownerRes = validateNameField(src.ownerTitle, { label: '你的称呼', min: 1, max: 10 })
  if (!ownerRes.ok) {
    return { ok: false, field: 'ownerTitle', message: ownerRes.message }
  }
  const inputMode = src.inputMode === undefined || src.inputMode === null || src.inputMode === ''
    ? 'vad'
    : String(src.inputMode)
  if (!ALLOWED_INPUT_MODES.includes(inputMode)) {
    return { ok: false, field: 'inputMode', message: '语音模式不受支持' }
  }
  const rawHotkey = src.hotkey === undefined || src.hotkey === null || src.hotkey === ''
    ? getDefaultHotkey(platform)
    : String(src.hotkey).trim()
  if (rawHotkey.length < 1 || rawHotkey.length > 32) {
    return { ok: false, field: 'hotkey', message: '快捷键格式无效' }
  }
  return {
    ok: true,
    data: {
      name: nameRes.value,
      ownerTitle: ownerRes.value,
      inputMode,
      hotkey: rawHotkey,
    },
  }
}

function validateProfilePatch(patch = {}) {
  const src = patch && typeof patch === 'object' ? patch : {}
  const next = {}

  if (src.name !== undefined) {
    const res = validateNameField(src.name, { label: '女儿名字', min: 1, max: 12 })
    if (!res.ok) return { ok: false, field: 'name', message: res.message }
    next.name = res.value
  }
  if (src.ownerTitle !== undefined) {
    const res = validateNameField(src.ownerTitle, { label: '你的称呼', min: 1, max: 10 })
    if (!res.ok) return { ok: false, field: 'ownerTitle', message: res.message }
    next.ownerTitle = res.value
  }
  if (src.inputMode !== undefined) {
    const mode = String(src.inputMode)
    if (!ALLOWED_INPUT_MODES.includes(mode)) {
      return { ok: false, field: 'inputMode', message: '语音模式不受支持' }
    }
    next.inputMode = mode
  }
  if (src.hotkey !== undefined) {
    const hk = String(src.hotkey).trim()
    if (hk.length < 1 || hk.length > 32) {
      return { ok: false, field: 'hotkey', message: '快捷键格式无效' }
    }
    next.hotkey = hk
  }

  return { ok: true, data: next }
}

function writeJsonAtomic(filePath, obj) {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${crypto.randomBytes(6).toString('hex')}.tmp`)
  fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8')
  fs.renameSync(tmpPath, filePath)
}

function isValidProfileObject(obj) {
  return Boolean(
    obj &&
      typeof obj === 'object' &&
      typeof obj.daughterId === 'string' &&
      DAUGHTER_ID_RE.test(obj.daughterId) &&
      typeof obj.name === 'string' &&
      obj.name.trim().length > 0 &&
      typeof obj.ownerTitle === 'string' &&
      obj.ownerTitle.trim().length > 0
  )
}

/**
 * Manage daughter profile directories under <userData>/OmniMate/daughters/<daughterId>/.
 * @param {{ userDataDir: string, platform?: string }} options
 */
function createDaughterStore({ userDataDir, platform = process.platform }) {
  if (!userDataDir || typeof userDataDir !== 'string') {
    throw new TypeError('userDataDir is required')
  }

  const rootDir = path.join(userDataDir, 'OmniMate')
  const daughtersDir = path.join(rootDir, 'daughters')
  const activeFilePath = path.join(rootDir, 'active.json')

  function getDaughterPaths(daughterId) {
    if (typeof daughterId !== 'string' || !DAUGHTER_ID_RE.test(daughterId)) {
      throw new Error('Invalid daughterId')
    }
    const dir = path.join(daughtersDir, daughterId)
    return {
      dir,
      profilePath: path.join(dir, 'profile.json'),
      dbPath: path.join(dir, 'memory.db'),
      backupsDir: path.join(dir, 'backups'),
      logsDir: path.join(dir, 'logs'),
    }
  }

  function readProfileFile(profilePath) {
    if (!fs.existsSync(profilePath)) return null
    try {
      const parsed = JSON.parse(fs.readFileSync(profilePath, 'utf8'))
      return isValidProfileObject(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  function loadActiveProfile() {
    if (fs.existsSync(activeFilePath)) {
      try {
        const activeMeta = JSON.parse(fs.readFileSync(activeFilePath, 'utf8'))
        const activeId = activeMeta && activeMeta.activeDaughterId
        if (typeof activeId === 'string' && DAUGHTER_ID_RE.test(activeId)) {
          const profile = readProfileFile(getDaughterPaths(activeId).profilePath)
          if (profile) return profile
        }
      } catch {
        // Fallback to scanning daughtersDir below
      }
    }

    if (!fs.existsSync(daughtersDir)) return null
    let entries = []
    try {
      entries = fs.readdirSync(daughtersDir, { withFileTypes: true })
    } catch {
      return null
    }

    const found = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !DAUGHTER_ID_RE.test(entry.name)) continue
      const profile = readProfileFile(path.join(daughtersDir, entry.name, 'profile.json'))
      if (profile && profile.daughterId === entry.name) {
        found.push(profile)
      }
    }
    if (found.length === 0) return null

    found.sort((a, b) => (Number(b.adoptedAt) || 0) - (Number(a.adoptedAt) || 0))
    const latest = found[0]
    try {
      writeJsonAtomic(activeFilePath, { activeDaughterId: latest.daughterId })
    } catch {
      // Non-fatal
    }
    return latest
  }

  function adoptDaughter(payload, { modelProfile = 'recommended' } = {}) {
    const validated = validateAdoptionPayload(payload, platform)
    if (!validated.ok) return validated

    const daughterId = crypto.randomUUID()
    const paths = getDaughterPaths(daughterId)
    fs.mkdirSync(paths.dir, { recursive: true })
    fs.mkdirSync(paths.backupsDir, { recursive: true })
    fs.mkdirSync(paths.logsDir, { recursive: true })

    const profile = {
      daughterId,
      name: validated.data.name,
      ownerTitle: validated.data.ownerTitle,
      adoptedAt: Date.now(),
      stage: 'initial',
      inputMode: validated.data.inputMode,
      hotkey: validated.data.hotkey,
      modelProfile: modelProfile || 'recommended',
      appearanceId: 'mochi_v1',
      schemaVersion: 1,
    }

    writeJsonAtomic(paths.profilePath, profile)
    writeJsonAtomic(activeFilePath, { activeDaughterId: daughterId })
    return { ok: true, profile, paths }
  }

  function updateActiveProfile(patch) {
    const current = loadActiveProfile()
    if (!current) {
      return { ok: false, message: '尚未完成领养' }
    }
    const validated = validateProfilePatch(patch)
    if (!validated.ok) return validated

    const updated = {
      ...current,
      ...validated.data,
    }
    const paths = getDaughterPaths(current.daughterId)
    writeJsonAtomic(paths.profilePath, updated)
    return { ok: true, profile: updated, paths }
  }

  return {
    rootDir,
    daughtersDir,
    activeFilePath,
    getDaughterPaths,
    loadActiveProfile,
    adoptDaughter,
    updateActiveProfile,
  }
}

module.exports = {
  DEFAULT_DAUGHTER_NAME,
  DEFAULT_OWNER_TITLE,
  ALLOWED_INPUT_MODES,
  getDefaultHotkey,
  validateNameField,
  validateAdoptionPayload,
  validateProfilePatch,
  createDaughterStore,
}
