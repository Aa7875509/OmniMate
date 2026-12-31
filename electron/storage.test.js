const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  ENC_PREFIX,
  HKDF_INFO_ENC,
  HKDF_INFO_FTS,
  HKDF_INFO_VEC,
  deriveSubKey,
  encryptField,
  decryptField,
  loadOrCreateMasterKey,
} = require('./storage/crypto')
const { SCHEMA_VERSION, openMemoryDb } = require('./storage/memoryDb')

function makeTempDir(prefix = 'om-storage-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function createFakeSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from(`MOCKENC:${plain}`, 'utf8'),
    decryptString: (buf) => {
      const s = Buffer.from(buf).toString('utf8')
      if (!s.startsWith('MOCKENC:')) throw new Error('Bad mock envelope')
      return s.slice('MOCKENC:'.length)
    },
  }
}

test('crypto HKDF 子密钥派生稳定且域分离', () => {
  const master = crypto.randomBytes(32)
  const kEnc1 = deriveSubKey(master, HKDF_INFO_ENC)
  const kEnc2 = deriveSubKey(master, HKDF_INFO_ENC)
  const kFts = deriveSubKey(master, HKDF_INFO_FTS)
  const kVec = deriveSubKey(master, HKDF_INFO_VEC)

  assert.equal(kEnc1.length, 32)
  assert.deepEqual(kEnc1, kEnc2)
  assert.notDeepEqual(kEnc1, kFts)
  assert.notDeepEqual(kEnc1, kVec)
  assert.notDeepEqual(kFts, kVec)
})

test('crypto AES-256-GCM 加解密往返且拒绝篡改与错密钥', () => {
  const key = crypto.randomBytes(32)
  const wrongKey = crypto.randomBytes(32)
  const plain = '我最喜欢吃草莓蛋糕啦！'

  const enc1 = encryptField(plain, key)
  const enc2 = encryptField(plain, key)
  assert.ok(enc1.startsWith(ENC_PREFIX))
  assert.notEqual(enc1, enc2) // random IV per encryption
  assert.equal(enc1.includes('草莓'), false)
  assert.equal(decryptField(enc1, key), plain)

  assert.throws(() => decryptField(enc1, wrongKey))
  const tamperedBuf = Buffer.from(enc1.slice(ENC_PREFIX.length), 'base64')
  tamperedBuf[tamperedBuf.length - 1] ^= 0xff
  assert.throws(() => decryptField(`${ENC_PREFIX}${tamperedBuf.toString('base64')}`, key))
  assert.throws(() => decryptField('plain-text', key))
})

test('loadOrCreateMasterKey 通过 safeStorage 持久化并跨实例恢复同一密钥', () => {
  const dir = makeTempDir()
  try {
    const safeStorage = createFakeSafeStorage()
    const first = loadOrCreateMasterKey({ rootDir: dir, safeStorage })
    const second = loadOrCreateMasterKey({ rootDir: dir, safeStorage })
    assert.equal(first.mode, 'safeStorage')
    assert.equal(second.mode, 'safeStorage')
    assert.deepEqual(first.masterKey, second.masterKey)
    assert.deepEqual(first.encKey, second.encKey)

    const encFile = path.join(dir, 'master.key.enc')
    assert.equal(fs.existsSync(encFile), true)
    assert.throws(() =>
      loadOrCreateMasterKey({
        rootDir: path.join(dir, 'no-keyring'),
        safeStorage: { isEncryptionAvailable: () => false },
        allowInsecureFallback: false,
      })
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('memoryDb Schema v1 字段级密文落盘、跨重启恢复最近 10 轮并过滤异常轮次', async () => {
  const dir = makeTempDir()
  const dbPath = path.join(dir, 'memory.db')
  const backupPath = path.join(dir, 'backups', 'snapshot.db')
  const daughterId = 'daughter-test-0001'
  const sessionId = 'session-test-0001'
  const encKey = deriveSubKey(crypto.randomBytes(32), HKDF_INFO_ENC)

  let db = null
  try {
    db = openMemoryDb({ dbPath, encKey })
    assert.equal(db.getSchemaVersion(), SCHEMA_VERSION)

    // 1. Write 12 complete normal turns (turn 1 mentions 喜欢吃草莓; later > 10 turns window checks slice)
    const t0 = Date.now() - 100000
    for (let i = 1; i <= 12; i++) {
      const userContent = i === 12 ? '我最喜欢吃草莓啦！' : `第 ${i} 轮主人提问`
      const asstContent = i === 12 ? '记下啦，以后给你留甜甜的草莓！' : `第 ${i} 轮女儿回复`
      db.appendConversation({
        daughterId,
        sessionId,
        role: 'user',
        content: userContent,
        source: i % 2 === 0 ? 'text' : 'voice',
        createdAt: t0 + i * 1000,
      })
      db.appendConversation({
        daughterId,
        sessionId,
        role: 'assistant',
        content: asstContent,
        emotion: 'happy',
        motion: 'nod_agree',
        source: i % 2 === 0 ? 'text' : 'voice',
        createdAt: t0 + i * 1000 + 1,
      })
    }

    // 2. Append system, interrupted, and safety_blocked rows that must be excluded from short-term history
    db.appendConversation({
      daughterId,
      sessionId,
      role: 'assistant',
      content: '开机招呼系统消息',
      source: 'system',
      createdAt: t0 + 20000,
    })
    db.appendConversation({
      daughterId,
      sessionId,
      role: 'user',
      content: '被打断的提问',
      source: 'voice',
      interrupted: 1,
      createdAt: t0 + 21000,
    })
    db.appendConversation({
      daughterId,
      sessionId,
      role: 'assistant',
      content: '被打断的半句回复',
      source: 'voice',
      interrupted: 1,
      createdAt: t0 + 21001,
    })
    db.appendConversation({
      daughterId,
      sessionId,
      role: 'user',
      content: '不合适安全拦截提问',
      source: 'text',
      safetyBlocked: 1,
      createdAt: t0 + 22000,
    })
    db.appendConversation({
      daughterId,
      sessionId,
      role: 'assistant',
      content: '安全拒答句',
      source: 'text',
      safetyBlocked: 1,
      createdAt: t0 + 22001,
    })

    // 3. Settings read/write
    db.setSetting('voice.mode', 'vad')
    db.setSetting('ui.scale', 1.0)
    assert.equal(db.getSetting('voice.mode'), 'vad')
    assert.deepEqual(db.getAllSettings(), { 'voice.mode': 'vad', 'ui.scale': 1 })

    // 4. Online Backup API snapshot (v2.14.0 migration readiness)
    await db.backupTo(backupPath)
    assert.equal(fs.existsSync(backupPath), true)
    assert.ok(fs.statSync(backupPath).size > 0)

    // 5. Inspect raw disk bytes (db + wal + backup) for zero plaintext leakage
    const needle = Buffer.from('草莓', 'utf8')
    const rawDb = fs.readFileSync(dbPath)
    assert.equal(rawDb.includes(needle), false, 'memory.db 不得包含明文')
    const walPath = `${dbPath}-wal`
    if (fs.existsSync(walPath)) {
      const rawWal = fs.readFileSync(walPath)
      assert.equal(rawWal.includes(needle), false, 'memory.db-wal 不得包含明文')
    }
    const rawBackup = fs.readFileSync(backupPath)
    assert.equal(rawBackup.includes(needle), false, 'backup snapshot 不得包含明文')

    // 6. Close and reopen DB to simulate full app restart
    db.close()
    db = openMemoryDb({ dbPath, encKey })

    const recent = db.listRecentConversations(daughterId, 50)
    assert.equal(recent.length, 29)
    assert.equal(db.countConversations(daughterId), 29)
    assert.equal(recent.some((r) => r.content.includes('草莓')), true)
    assert.equal(typeof db.getLastConversationTime(daughterId), 'number')
    assert.ok(db.getLastConversationTime(daughterId) > 0)

    const shortTerm = db.getShortTermHistory(daughterId, 10)
    assert.equal(shortTerm.length, 20)
    assert.equal(shortTerm[0].role, 'user')
    assert.equal(shortTerm[0].content, '第 3 轮主人提问')
    assert.equal(shortTerm[18].role, 'user')
    assert.equal(shortTerm[18].content, '我最喜欢吃草莓啦！')
    assert.equal(shortTerm[19].role, 'assistant')
    assert.equal(shortTerm[19].content, '记下啦，以后给你留甜甜的草莓！')
    assert.equal(shortTerm.some((m) => m.content.includes('被打断') || m.content.includes('安全')), false)

    // Strict alternating user/assistant order
    for (let i = 0; i < shortTerm.length; i++) {
      assert.equal(shortTerm[i].role, i % 2 === 0 ? 'user' : 'assistant')
    }

    // 7. Clear conversations wipes everything completely
    const cleared = db.clearConversations(daughterId)
    assert.equal(cleared.deleted, 29)
    assert.equal(db.countConversations(daughterId), 0)
    assert.equal(db.getLastConversationTime(daughterId), null)
    assert.deepEqual(db.listRecentConversations(daughterId, 50), [])
    assert.deepEqual(db.getShortTermHistory(daughterId, 10), [])
  } finally {
    if (db) {
      try {
        db.close()
      } catch {
        // ignore
      }
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
