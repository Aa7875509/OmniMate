const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function buildSakuraDotPngDataUrl(size = 16) {
  const rowLen = 1 + size * 4
  const raw = Buffer.alloc(rowLen * size)
  const center = (size - 1) / 2
  const radius = size * 0.44
  for (let y = 0; y < size; y++) {
    raw[y * rowLen] = 0
    for (let x = 0; x < size; x++) {
      const dx = x - center
      const dy = y - center
      const dist = Math.hypot(dx, dy)
      const off = y * rowLen + 1 + x * 4
      if (dist <= radius) {
        const edge = Math.max(0, Math.min(1, radius - dist + 0.5))
        raw[off] = 255
        raw[off + 1] = 153
        raw[off + 2] = 179
        raw[off + 3] = Math.round(edge * 255)
      } else {
        raw[off + 3] = 0
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', zlib.deflateSync(raw)),
    makePngChunk('IEND', Buffer.alloc(0)),
  ])
  return `data:image/png;base64,${png.toString('base64')}`
}

const FALLBACK_TRAY_ICON_DATA_URL = buildSakuraDotPngDataUrl(16)

function createTrayIcon({ repoRoot, nativeImage, platform = process.platform }) {
  const candidates = [
    repoRoot ? path.join(repoRoot, 'public', 'mochi-2d', 'bust', 'expr_happy.png') : null,
    repoRoot ? path.join(repoRoot, 'dist', 'mochi-2d', 'bust', 'expr_happy.png') : null,
    // 打包后图片被解到 asar 外，原生图片接口读不到 asar 内的文件
    repoRoot && repoRoot.endsWith('.asar')
      ? path.join(repoRoot.replace(/\.asar$/, '.asar.unpacked'), 'dist', 'mochi-2d', 'bust', 'expr_happy.png')
      : null,
  ].filter(Boolean)

  const iconSize = platform === 'darwin' ? 18 : 20
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue
      const img = nativeImage.createFromPath(filePath)
      if (img && !img.isEmpty()) {
        return img.resize({ width: iconSize, height: iconSize, quality: 'good' })
      }
    } catch {
      // fall through to next candidate
    }
  }
  return nativeImage.createFromDataURL(FALLBACK_TRAY_ICON_DATA_URL)
}

/**
 * Pure builder for the system tray context menu template.
 * @param {object} state
 * @param {object} actions
 */
function buildTrayMenuTemplate(state = {}, actions = {}) {
  const daughterName = state.daughterName || '小糯米'
  const adopted = Boolean(state.adopted)
  const visible = state.visible !== false
  const inputMode = state.inputMode || 'vad'
  const hotkey = state.hotkey || 'Option+Space'
  const aiStatusText = state.aiStatusText || '准备中'
  const pttActive = Boolean(state.pttActive)
  const bossKeyLabel = state.bossKeyLabel || 'Cmd/Ctrl+Shift+H'

  const statusSummary = pttActive ? '正在录音 (PTT)' : aiStatusText
  const template = [
    { label: `${daughterName}：${statusSummary}`, enabled: false },
    { type: 'separator' },
    {
      label: `${visible ? '隐藏' : '显示'}${daughterName} (${bossKeyLabel})`,
      click: () => actions.toggleVisibility && actions.toggleVisibility(),
    },
  ]

  if (adopted) {
    template.push(
      {
        label: '语音模式',
        submenu: [
          {
            label: `按住说话 (PTT · ${hotkey})`,
            type: 'radio',
            checked: inputMode === 'ptt',
            click: () => actions.setVoiceMode && actions.setVoiceMode('ptt'),
          },
          {
            label: '持续监听 (VAD)',
            type: 'radio',
            checked: inputMode === 'vad',
            click: () => actions.setVoiceMode && actions.setVoiceMode('vad'),
          },
          {
            label: '仅文字 / 静音',
            type: 'radio',
            checked: inputMode === 'muted',
            click: () => actions.setVoiceMode && actions.setVoiceMode('muted'),
          },
        ],
      },
      {
        label: `打字跟${daughterName}聊...`,
        accelerator: 'CmdOrCtrl+K',
        click: () => actions.openTextInput && actions.openTextInput(),
      },
      {
        label: '打断说话 (Esc)',
        click: () => actions.interruptSpeech && actions.interruptSpeech(),
      }
    )
  }

  template.push({ type: 'separator' })

  if (adopted) {
    template.push({
      label: '档案与聊天记录...',
      click: () => actions.openSettings && actions.openSettings(),
    })
  }

  template.push({
    label: '大模型设置...',
    click: () => actions.openLlmSettings && actions.openLlmSettings(),
  })

  if (adopted) {
    template.push({
      label: '重置位置回右下角',
      click: () => actions.resetPosition && actions.resetPosition(),
    })
  }

  template.push(
    { type: 'separator' },
    {
      label: '退出 Omni Mate',
      click: () => actions.quit && actions.quit(),
    }
  )

  return template
}

function createTrayManager({
  Tray,
  Menu,
  nativeImage,
  repoRoot,
  platform = process.platform,
  getState,
  actions,
}) {
  const icon = createTrayIcon({ repoRoot, nativeImage, platform })
  const tray = new Tray(icon)

  function refresh() {
    if (!tray || tray.isDestroyed()) return
    const state = typeof getState === 'function' ? getState() : {}
    const daughterName = state.daughterName || '小糯米'
    const menu = Menu.buildFromTemplate(buildTrayMenuTemplate(state, actions))
    tray.setToolTip(`Omni Mate · ${daughterName}`)
    tray.setContextMenu(menu)
  }

  if (platform !== 'darwin') {
    tray.on('click', () => {
      if (actions && typeof actions.toggleVisibility === 'function') {
        actions.toggleVisibility()
      }
    })
  }

  refresh()

  return {
    tray,
    refresh,
    dispose() {
      if (tray && !tray.isDestroyed()) {
        tray.destroy()
      }
    },
  }
}

module.exports = {
  FALLBACK_TRAY_ICON_DATA_URL,
  createTrayIcon,
  buildTrayMenuTemplate,
  createTrayManager,
}
