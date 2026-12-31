const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const { decryptField, encryptField } = require('./crypto')

const SCHEMA_VERSION = 1
const ALLOWED_ROLES = new Set(['user', 'assistant'])
const ALLOWED_SOURCES = new Set(['voice', 'text', 'system'])

const SCHEMA_V1_SQL = `
CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  daughter_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  emotion TEXT,
  motion TEXT,
  source TEXT NOT NULL DEFAULT 'voice' CHECK (source IN ('voice', 'text', 'system')),
  interrupted INTEGER NOT NULL DEFAULT 0,
  safety_blocked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conv_daughter_time ON conversations (daughter_id, created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`

/**
 * Open and initialize a Schema v1 encrypted-field SQLite database.
 * @param {object} options
 * @param {string} options.dbPath
 * @param {Buffer} options.encKey
 */
function openMemoryDb({ dbPath, encKey }) {
  if (!dbPath || typeof dbPath !== 'string') {
    throw new TypeError('dbPath is required')
  }
  if (!Buffer.isBuffer(encKey) || encKey.length !== 32) {
    throw new TypeError('encKey must be a 32-byte Buffer')
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('secure_delete = ON')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA_V1_SQL)
  db.prepare('INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (?, ?)').run(
    SCHEMA_VERSION,
    Date.now()
  )

  const stmtInsertConv = db.prepare(`
    INSERT INTO conversations (
      daughter_id, session_id, role, content, emotion, motion, source, interrupted, safety_blocked, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const stmtListRecent = db.prepare(`
    SELECT id, daughter_id, session_id, role, content, emotion, motion, source, interrupted, safety_blocked, created_at
    FROM conversations
    WHERE daughter_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `)

  const stmtHistoryCandidates = db.prepare(`
    SELECT id, role, content, emotion, motion, source, interrupted
    FROM conversations
    WHERE daughter_id = ? AND safety_blocked = 0 AND source IN ('voice', 'text')
    ORDER BY id DESC
    LIMIT ?
  `)

  const stmtCountConv = db.prepare(`
    SELECT COUNT(*) AS cnt FROM conversations WHERE daughter_id = ?
  `)

  const stmtLastConvTime = db.prepare(`
    SELECT MAX(created_at) AS last_ts FROM conversations WHERE daughter_id = ? AND role = 'user'
  `)

  const stmtClearConv = db.prepare(`
    DELETE FROM conversations WHERE daughter_id = ?
  `)

  const stmtGetSetting = db.prepare(`
    SELECT value_json FROM app_settings WHERE key = ?
  `)

  const stmtSetSetting = db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `)

  const stmtGetAllSettings = db.prepare(`
    SELECT key, value_json FROM app_settings
  `)

  function safeDecrypt(value) {
    try {
      return { ok: true, text: decryptField(value, encKey) }
    } catch {
      return { ok: false, text: '[无法解密]' }
    }
  }

  function getSchemaVersion() {
    const row = db.prepare('SELECT MAX(version) AS v FROM schema_version').get()
    return row && typeof row.v === 'number' ? row.v : 0
  }

  function appendConversation({
    daughterId,
    sessionId,
    role,
    content,
    emotion = null,
    motion = null,
    source = 'voice',
    interrupted = 0,
    safetyBlocked = 0,
    createdAt = Date.now(),
  }) {
    if (!daughterId || typeof daughterId !== 'string') {
      throw new TypeError('daughterId is required')
    }
    if (!sessionId || typeof sessionId !== 'string') {
      throw new TypeError('sessionId is required')
    }
    if (!ALLOWED_ROLES.has(role)) {
      throw new TypeError(`Invalid conversation role: ${role}`)
    }
    if (!ALLOWED_SOURCES.has(source)) {
      throw new TypeError(`Invalid conversation source: ${source}`)
    }

    const encrypted = encryptField(String(content ?? ''), encKey)
    const info = stmtInsertConv.run(
      daughterId,
      sessionId,
      role,
      encrypted,
      emotion ? String(emotion) : null,
      motion ? String(motion) : null,
      source,
      interrupted ? 1 : 0,
      safetyBlocked ? 1 : 0,
      Math.floor(Number(createdAt) || Date.now())
    )
    return { id: Number(info.lastInsertRowid) }
  }

  function listRecentConversations(daughterId, limit = 50) {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)))
    const rows = stmtListRecent.all(daughterId, safeLimit).reverse()
    return rows.map((r) => ({
      id: r.id,
      daughterId: r.daughter_id,
      sessionId: r.session_id,
      role: r.role,
      content: safeDecrypt(r.content).text,
      emotion: r.emotion || null,
      motion: r.motion || null,
      source: r.source,
      interrupted: Boolean(r.interrupted),
      safetyBlocked: Boolean(r.safety_blocked),
      createdAt: r.created_at,
    }))
  }

  /**
   * Recover up to maxTurns complete, non-interrupted, non-blocked (user, assistant) pairs in chronological order.
   * @param {string} daughterId
   * @param {number} [maxTurns]
   */
  function getShortTermHistory(daughterId, maxTurns = 10) {
    const safeTurns = Math.max(0, Math.min(50, Math.floor(Number(maxTurns) || 10)))
    if (safeTurns === 0) return []
    const rows = stmtHistoryCandidates.all(daughterId, safeTurns * 6).reverse()

    const pairs = []
    let pendingUser = null
    for (const row of rows) {
      if (row.role === 'user') {
        pendingUser = row
        continue
      }
      if (row.role === 'assistant') {
        if (row.interrupted) {
          pendingUser = null
          continue
        }
        if (pendingUser) {
          const userDec = safeDecrypt(pendingUser.content)
          const asstDec = safeDecrypt(row.content)
          if (userDec.ok && asstDec.ok && userDec.text.trim() && asstDec.text.trim()) {
            pairs.push([
              { role: 'user', content: userDec.text, emotion: null, motion: null },
              {
                role: 'assistant',
                content: asstDec.text,
                emotion: row.emotion || 'neutral',
                motion: row.motion || 'none',
              },
            ])
          }
          pendingUser = null
        }
      }
    }

    const flat = []
    for (const [u, a] of pairs.slice(-safeTurns)) {
      flat.push(u, a)
    }
    return flat
  }

  function clearConversations(daughterId) {
    const info = stmtClearConv.run(daughterId)
    try {
      db.pragma('wal_checkpoint(TRUNCATE)')
    } catch {
      // ignore checkpoint failure if busy
    }
    return { deleted: info.changes }
  }

  function countConversations(daughterId) {
    const row = stmtCountConv.get(daughterId)
    return row ? Number(row.cnt) : 0
  }

  function getLastConversationTime(daughterId) {
    const row = stmtLastConvTime.get(daughterId)
    return row && typeof row.last_ts === 'number' ? row.last_ts : null
  }

  function getSetting(key, defaultValue = null) {
    const row = stmtGetSetting.get(String(key))
    if (!row) return defaultValue
    try {
      return JSON.parse(row.value_json)
    } catch {
      return defaultValue
    }
  }

  function setSetting(key, value) {
    stmtSetSetting.run(String(key), JSON.stringify(value), Date.now())
  }

  function getAllSettings() {
    const rows = stmtGetAllSettings.all()
    const out = {}
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json)
      } catch {
        // skip corrupted JSON entry
      }
    }
    return out
  }

  async function backupTo(targetPath) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    await db.backup(targetPath)
    return { ok: true, targetPath }
  }

  function close() {
    try {
      db.pragma('wal_checkpoint(PASSIVE)')
    } catch {
      // ignore
    }
    db.close()
  }

  return {
    dbPath,
    getSchemaVersion,
    appendConversation,
    listRecentConversations,
    getShortTermHistory,
    clearConversations,
    countConversations,
    getLastConversationTime,
    getSetting,
    setSetting,
    getAllSettings,
    backupTo,
    close,
  }
}

module.exports = {
  SCHEMA_VERSION,
  openMemoryDb,
}
