const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const ENC_PREFIX = 'v1:'
const HKDF_INFO_ENC = 'omni/enc/v1'
const HKDF_INFO_FTS = 'omni/fts/v1'
const HKDF_INFO_VEC = 'omni/vec/v1'

const KEY_BYTE_LENGTH = 32
const IV_BYTE_LENGTH = 12
const TAG_BYTE_LENGTH = 16

function assertKeyBuffer(buf, label = 'key') {
  if (!Buffer.isBuffer(buf) || buf.length !== KEY_BYTE_LENGTH) {
    throw new TypeError(`${label} must be a 32-byte Buffer`)
  }
}

/**
 * Derive a 32-byte subkey using HKDF-SHA256 (compatible with v2.14.0 M4.1).
 * @param {Buffer} masterKey
 * @param {string} info
 * @returns {Buffer}
 */
function deriveSubKey(masterKey, info) {
  assertKeyBuffer(masterKey, 'masterKey')
  if (typeof info !== 'string' || !info) {
    throw new TypeError('info must be a non-empty string')
  }
  return Buffer.from(
    crypto.hkdfSync('sha256', masterKey, Buffer.alloc(0), Buffer.from(info, 'utf8'), KEY_BYTE_LENGTH)
  )
}

/**
 * Encrypt a plaintext string using AES-256-GCM.
 * Format: v1:<base64(iv[12] || authTag[16] || ciphertext)>
 * @param {string} plaintext
 * @param {Buffer} encKey
 * @returns {string}
 */
function encryptField(plaintext, encKey) {
  assertKeyBuffer(encKey, 'encKey')
  const iv = crypto.randomBytes(IV_BYTE_LENGTH)
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv)
  const ciphertext = Buffer.concat([cipher.update(String(plaintext ?? ''), 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${ENC_PREFIX}${Buffer.concat([iv, authTag, ciphertext]).toString('base64')}`
}

/**
 * Decrypt a v1 AES-256-GCM field string. Throws on invalid format, wrong key, or tampering.
 * @param {string} encoded
 * @param {Buffer} encKey
 * @returns {string}
 */
function decryptField(encoded, encKey) {
  assertKeyBuffer(encKey, 'encKey')
  if (typeof encoded !== 'string' || !encoded.startsWith(ENC_PREFIX)) {
    throw new Error('Invalid encrypted field prefix')
  }
  const buf = Buffer.from(encoded.slice(ENC_PREFIX.length), 'base64')
  if (buf.length < IV_BYTE_LENGTH + TAG_BYTE_LENGTH) {
    throw new Error('Encrypted field payload is truncated')
  }
  const iv = buf.subarray(0, IV_BYTE_LENGTH)
  const authTag = buf.subarray(IV_BYTE_LENGTH, IV_BYTE_LENGTH + TAG_BYTE_LENGTH)
  const ciphertext = buf.subarray(IV_BYTE_LENGTH + TAG_BYTE_LENGTH)
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, iv)
  decipher.setAuthTag(authTag)
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return plain.toString('utf8')
}

function writeFileAtomic(filePath, data, mode = 0o600) {
  const dir = path.dirname(filePath)
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${crypto.randomBytes(6).toString('hex')}.tmp`)
  fs.writeFileSync(tmpPath, data, { mode })
  fs.renameSync(tmpPath, filePath)
}

function parseHexKey(hexText) {
  const clean = String(hexText || '').trim()
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error('Stored master key has invalid format')
  }
  const key = Buffer.from(clean, 'hex')
  assertKeyBuffer(key, 'masterKey')
  return key
}

/**
 * Load or create the local 32-byte master key, protected by Electron safeStorage when available.
 * Never logs key material or plaintext.
 * @param {object} options
 * @param {string} options.rootDir
 * @param {Electron.SafeStorage | null | undefined} options.safeStorage
 * @param {boolean} [options.allowInsecureFallback]
 * @returns {{ masterKey: Buffer, encKey: Buffer, mode: 'safeStorage' | 'local-fallback' }}
 */
function loadOrCreateMasterKey({ rootDir, safeStorage, allowInsecureFallback = false }) {
  if (!rootDir || typeof rootDir !== 'string') {
    throw new TypeError('rootDir is required')
  }
  fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 })

  const canUseSafeStorage =
    safeStorage &&
    typeof safeStorage.isEncryptionAvailable === 'function' &&
    safeStorage.isEncryptionAvailable()

  if (canUseSafeStorage) {
    const keyPath = path.join(rootDir, 'master.key.enc')
    let masterKey
    if (fs.existsSync(keyPath)) {
      const encryptedBuf = fs.readFileSync(keyPath)
      const decryptedHex = safeStorage.decryptString(encryptedBuf)
      masterKey = parseHexKey(decryptedHex)
    } else {
      masterKey = crypto.randomBytes(KEY_BYTE_LENGTH)
      const encryptedBuf = safeStorage.encryptString(masterKey.toString('hex'))
      writeFileAtomic(keyPath, encryptedBuf, 0o600)
    }
    return {
      masterKey,
      encKey: deriveSubKey(masterKey, HKDF_INFO_ENC),
      mode: 'safeStorage',
    }
  }

  if (allowInsecureFallback) {
    const keyPath = path.join(rootDir, 'master.key.local')
    let masterKey
    if (fs.existsSync(keyPath)) {
      masterKey = parseHexKey(fs.readFileSync(keyPath, 'utf8'))
    } else {
      masterKey = crypto.randomBytes(KEY_BYTE_LENGTH)
      writeFileAtomic(keyPath, masterKey.toString('hex'), 0o600)
    }
    console.warn('[OmniMate Storage] System keyring unavailable; using restricted local fallback key file.')
    return {
      masterKey,
      encKey: deriveSubKey(masterKey, HKDF_INFO_ENC),
      mode: 'local-fallback',
    }
  }

  throw new Error('System keyring (safeStorage) is unavailable')
}

module.exports = {
  ENC_PREFIX,
  HKDF_INFO_ENC,
  HKDF_INFO_FTS,
  HKDF_INFO_VEC,
  deriveSubKey,
  encryptField,
  decryptField,
  loadOrCreateMasterKey,
}
