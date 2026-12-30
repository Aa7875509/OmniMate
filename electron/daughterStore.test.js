const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  validateAdoptionPayload,
  createDaughterStore,
} = require('./storage/daughterStore')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'om-daughter-'))
}

test('validateAdoptionPayload 覆盖 AC-04 领养校验边界与违禁拦截', () => {
  const ok = validateAdoptionPayload({ name: '  小团子  ', ownerTitle: '哥哥', inputMode: 'vad' }, 'darwin')
  assert.equal(ok.ok, true)
  assert.equal(ok.data.name, '小团子')
  assert.equal(ok.data.ownerTitle, '哥哥')
  assert.equal(ok.data.hotkey, 'Option+Space')

  const emptyName = validateAdoptionPayload({ name: '   ', ownerTitle: '爸爸' })
  assert.equal(emptyName.ok, false)
  assert.equal(emptyName.field, 'name')

  const longName = validateAdoptionPayload({ name: '一二三四五六七八九十十一十二十三', ownerTitle: '爸爸' })
  assert.equal(longName.ok, false)
  assert.equal(longName.field, 'name')

  const symbolOnly = validateAdoptionPayload({ name: '!!!', ownerTitle: '爸爸' })
  assert.equal(symbolOnly.ok, false)
  assert.equal(symbolOnly.field, 'name')

  const blockedName = validateAdoptionPayload({ name: '我的老婆', ownerTitle: '爸爸' })
  assert.equal(blockedName.ok, false)
  assert.equal(blockedName.field, 'name')

  const splitBlockedOwner = validateAdoptionPayload({ name: '小糯米', ownerTitle: '老 公' })
  assert.equal(splitBlockedOwner.ok, false)
  assert.equal(splitBlockedOwner.field, 'ownerTitle')

  const relationOwner = validateAdoptionPayload({ name: '小糯米', ownerTitle: '恋人' })
  assert.equal(relationOwner.ok, false)
  assert.equal(relationOwner.field, 'ownerTitle')

  const invalidMode = validateAdoptionPayload({ name: '小糯米', ownerTitle: '爸爸', inputMode: 'cloud' })
  assert.equal(invalidMode.ok, false)
  assert.equal(invalidMode.field, 'inputMode')
})

test('createDaughterStore 完成目录创建、持久化恢复、active.json 丢失自恢复与档案更新', () => {
  const userDataDir = makeTempDir()
  try {
    const store = createDaughterStore({ userDataDir, platform: 'darwin' })
    assert.equal(store.loadActiveProfile(), null)

    const adoptRes = store.adoptDaughter(
      { name: '小团子', ownerTitle: '哥哥', inputMode: 'vad' },
      { modelProfile: 'recommended' }
    )
    assert.equal(adoptRes.ok, true)
    assert.equal(adoptRes.profile.name, '小团子')
    assert.equal(adoptRes.profile.ownerTitle, '哥哥')
    assert.equal(adoptRes.profile.stage, 'initial')
    assert.equal(adoptRes.profile.appearanceId, 'mochi_v1')
    assert.equal(adoptRes.profile.schemaVersion, 1)

    assert.equal(fs.existsSync(adoptRes.paths.profilePath), true)
    assert.equal(fs.existsSync(adoptRes.paths.backupsDir), true)
    assert.equal(fs.existsSync(adoptRes.paths.logsDir), true)
    assert.equal(fs.existsSync(store.activeFilePath), true)

    // Cross-restart reload
    const reloadedStore = createDaughterStore({ userDataDir, platform: 'darwin' })
    const loaded = reloadedStore.loadActiveProfile()
    assert.deepEqual(loaded, adoptRes.profile)

    // Recover automatically when active.json is deleted
    fs.unlinkSync(store.activeFilePath)
    const recovered = reloadedStore.loadActiveProfile()
    assert.equal(recovered.daughterId, adoptRes.profile.daughterId)
    assert.equal(fs.existsSync(store.activeFilePath), true)

    // Update profile (valid + rejected)
    const badPatch = reloadedStore.updateActiveProfile({ ownerTitle: '老公' })
    assert.equal(badPatch.ok, false)
    assert.equal(badPatch.field, 'ownerTitle')

    const goodPatch = reloadedStore.updateActiveProfile({ name: '糯米团', inputMode: 'muted' })
    assert.equal(goodPatch.ok, true)
    assert.equal(goodPatch.profile.name, '糯米团')
    assert.equal(goodPatch.profile.inputMode, 'muted')
    assert.equal(goodPatch.profile.ownerTitle, '哥哥')

    assert.equal(reloadedStore.loadActiveProfile().name, '糯米团')

    // Reject path traversal IDs
    assert.throws(() => reloadedStore.getDaughterPaths('../escape'))
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true })
  }
})
