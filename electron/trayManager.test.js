const test = require('node:test')
const assert = require('node:assert/strict')
const { FALLBACK_TRAY_ICON_DATA_URL, buildTrayMenuTemplate } = require('./trayManager')

test('FALLBACK_TRAY_ICON_DATA_URL 是合法 PNG DataURL', () => {
  assert.ok(FALLBACK_TRAY_ICON_DATA_URL.startsWith('data:image/png;base64,'))
  const buf = Buffer.from(FALLBACK_TRAY_ICON_DATA_URL.slice('data:image/png;base64,'.length), 'base64')
  assert.deepEqual(Array.from(buf.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10])
})

test('buildTrayMenuTemplate 在已领养态包含完整托盘操作与 D19 大模型设置', () => {
  const calls = []
  const tpl = buildTrayMenuTemplate(
    {
      daughterName: '小团子',
      adopted: true,
      visible: true,
      inputMode: 'ptt',
      hotkey: 'Option+Space',
      aiStatusText: '按住说话 (PTT)',
      bossKeyLabel: 'Cmd+Shift+H',
    },
    {
      toggleVisibility: () => calls.push('toggle'),
      setVoiceMode: (m) => calls.push(`mode:${m}`),
      openTextInput: () => calls.push('text'),
      interruptSpeech: () => calls.push('interrupt'),
      openSettings: () => calls.push('settings'),
      openLlmSettings: () => calls.push('llm'),
      resetPosition: () => calls.push('reset'),
      quit: () => calls.push('quit'),
    }
  )

  const labels = tpl.map((item) => item.label).filter(Boolean)
  assert.ok(labels.some((l) => l.includes('隐藏小团子 (Cmd+Shift+H)')))
  assert.ok(labels.includes('语音模式'))
  assert.ok(labels.some((l) => l.includes('打字跟小团子聊')))
  assert.ok(labels.includes('打断说话 (Esc)'))
  assert.ok(labels.includes('档案与聊天记录...'))
  assert.ok(labels.includes('大模型设置...'))
  assert.ok(labels.includes('重置位置回右下角'))
  assert.ok(labels.includes('退出 Omni Mate'))

  const voiceMenu = tpl.find((item) => item.label === '语音模式')
  assert.equal(voiceMenu.submenu.length, 3)
  assert.equal(voiceMenu.submenu[0].checked, true) // ptt
  assert.equal(voiceMenu.submenu[1].checked, false) // vad
  assert.equal(voiceMenu.submenu[2].checked, false) // muted

  voiceMenu.submenu[1].click()
  voiceMenu.submenu[2].click()
  tpl.find((item) => item.label === '大模型设置...').click()
  assert.deepEqual(calls, ['mode:vad', 'mode:muted', 'llm'])
})

test('buildTrayMenuTemplate 在未领养态返回精简菜单并保留大模型设置与退出', () => {
  const tpl = buildTrayMenuTemplate({
    daughterName: '小糯米',
    adopted: false,
    visible: false,
    bossKeyLabel: 'Cmd+Shift+H',
  })
  const labels = tpl.map((item) => item.label).filter(Boolean)
  assert.ok(labels.some((l) => l.includes('显示小糯米')))
  assert.equal(labels.includes('语音模式'), false)
  assert.equal(labels.includes('重置位置回右下角'), false)
  assert.ok(labels.includes('大模型设置...'))
  assert.ok(labels.includes('退出 Omni Mate'))
})
