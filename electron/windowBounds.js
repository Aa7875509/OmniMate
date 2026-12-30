const DEFAULT_WINDOW_SIZE = {
  width: 260,
  height: 380
}

const ADOPT_WINDOW_SIZE = {
  width: 520,
  height: 600
}

const SETTINGS_WINDOW_SIZE = {
  width: 520,
  height: 600
}

const MODEL_MISSING_WINDOW_SIZE = {
  width: 560,
  height: 620
}

const DEFAULT_MARGIN = 20

/**
 * 计算窗口在工作区内居中的位置与尺寸，且不超过工作区大小。
 * @param {{ x: number, y: number, width: number, height: number }} workArea
 * @param {{ width: number, height: number }} [size]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function getCenteredBounds(workArea, size = ADOPT_WINDOW_SIZE) {
  const width = Math.min(size.width, workArea.width)
  const height = Math.min(size.height, workArea.height)
  const x = Math.round(workArea.x + (workArea.width - width) / 2)
  const y = Math.round(workArea.y + (workArea.height - height) / 2)
  return { x, y, width, height }
}

/**
 * 计算窗口贴近桌面工作区右下角的位置与尺寸。
 * @param {{ x: number, y: number, width: number, height: number }} workArea
 * @param {{ width: number, height: number }} [size]
 * @param {number} [margin]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function getBottomRightBounds(workArea, size = DEFAULT_WINDOW_SIZE, margin = DEFAULT_MARGIN) {
  const width = Math.min(size.width, workArea.width)
  const height = Math.min(size.height, workArea.height)
  const x = Math.max(workArea.x, Math.round(workArea.x + workArea.width - width - margin))
  const y = Math.max(workArea.y, Math.round(workArea.y + workArea.height - height - margin))
  return { x, y, width, height }
}

/**
 * 判断鼠标屏幕坐标是否处于窗口右上角热区。
 * @param {{ x: number, y: number }} point
 * @param {{ x: number, y: number, width: number, height: number }} bounds
 * @returns {boolean}
 */
function isPointInTopRightZone(point, bounds) {
  const minX = bounds.x + bounds.width * 0.45
  const maxX = bounds.x + bounds.width
  const minY = bounds.y
  const maxY = bounds.y + bounds.height * 0.42
  return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY
}

/**
 * 根据拖动起点与当前光标屏幕坐标计算新的窗口位置（保持原始宽高不变）。
 * @param {{ x: number, y: number, width: number, height: number }} startBounds
 * @param {{ x: number, y: number }} startCursor
 * @param {{ x: number, y: number }} currentCursor
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function computeDraggedBounds(startBounds, startCursor, currentCursor) {
  return {
    x: Math.round(startBounds.x + (currentCursor.x - startCursor.x)),
    y: Math.round(startBounds.y + (currentCursor.y - startCursor.y)),
    width: startBounds.width,
    height: startBounds.height
  }
}

/**
 * 根据历史保存坐标与当前显示器工作区列表恢复桌宠窗口位置。
 * 若原显示器已断开（例如拔掉外接屏），自动复位到主屏右下角。
 * @param {{ x: number, y: number } | null | undefined} savedPos
 * @param {Array<{ x: number, y: number, width: number, height: number }>} displayWorkAreas
 * @param {{ x: number, y: number, width: number, height: number }} primaryWorkArea
 * @param {{ width: number, height: number }} [size]
 * @param {number} [margin]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function resolveRestoredPetBounds(
  savedPos,
  displayWorkAreas,
  primaryWorkArea,
  size = DEFAULT_WINDOW_SIZE,
  margin = DEFAULT_MARGIN
) {
  const validPos =
    savedPos &&
    typeof savedPos === 'object' &&
    Number.isFinite(savedPos.x) &&
    Number.isFinite(savedPos.y)
  const areas = Array.isArray(displayWorkAreas) ? displayWorkAreas : []
  if (!validPos || areas.length === 0) {
    return getBottomRightBounds(primaryWorkArea, size, margin)
  }

  const cx = savedPos.x + size.width / 2
  const cy = savedPos.y + size.height / 2
  const matched = areas.find(
    (area) => cx >= area.x && cx <= area.x + area.width && cy >= area.y && cy <= area.y + area.height
  )
  if (!matched) {
    return getBottomRightBounds(primaryWorkArea, size, margin)
  }

  const width = Math.min(size.width, matched.width)
  const height = Math.min(size.height, matched.height)
  const minX = matched.x
  const maxX = matched.x + Math.max(0, matched.width - width)
  const minY = matched.y
  const maxY = matched.y + Math.max(0, matched.height - height)
  const x = Math.round(Math.max(minX, Math.min(maxX, savedPos.x)))
  const y = Math.round(Math.max(minY, Math.min(maxY, savedPos.y)))
  return { x, y, width, height }
}

module.exports = {
  DEFAULT_WINDOW_SIZE,
  ADOPT_WINDOW_SIZE,
  SETTINGS_WINDOW_SIZE,
  MODEL_MISSING_WINDOW_SIZE,
  DEFAULT_MARGIN,
  getCenteredBounds,
  getBottomRightBounds,
  resolveRestoredPetBounds,
  isPointInTopRightZone,
  computeDraggedBounds
}
