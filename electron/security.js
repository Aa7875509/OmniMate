/**
 * 判断渲染进程导航目标是否处于本地白名单内。
 * @param {string} url
 * @param {boolean} isDev
 * @returns {boolean}
 */
function isAllowedNavigationUrl(url, isDev) {
  if (typeof url !== 'string') return false
  if (url.startsWith('file:')) return true
  if (isDev && url.startsWith('http://127.0.0.1:5173')) return true
  return false
}

module.exports = { isAllowedNavigationUrl }
