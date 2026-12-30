const test = require('node:test')
const assert = require('node:assert/strict')
const { isAllowedNavigationUrl } = require('./security')

test('允许加载本地文件协议', () => {
  assert.equal(isAllowedNavigationUrl('file:///app/dist/index.html', false), true)
  assert.equal(isAllowedNavigationUrl('file:///app/dist/index.html', true), true)
})

test('仅开发模式允许本地 Vite 地址', () => {
  assert.equal(isAllowedNavigationUrl('http://127.0.0.1:5173/', true), true)
  assert.equal(isAllowedNavigationUrl('http://127.0.0.1:5173/', false), false)
})

test('拦截外部网址', () => {
  assert.equal(isAllowedNavigationUrl('https://example.com', true), false)
  assert.equal(isAllowedNavigationUrl('https://example.com', false), false)
})
