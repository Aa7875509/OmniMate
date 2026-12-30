const test = require('node:test')
const assert = require('node:assert/strict')
const { createAuth } = require('./auth')

test('登录成功带回账号', async () => {
  const auth = createAuth({
    async login() {
      return { token: 't', user: { id: '1', username: 'xiaobao' } }
    },
    async register() {
      return { token: 't', user: { username: 'new' } }
    }
  })
  const result = await auth.login('xiaobao', '123456')
  assert.equal(result.ok, true)
  assert.equal(result.username, 'xiaobao')
})

test('后台拒绝时把原因交回页面', async () => {
  const auth = createAuth({
    async login() {
      throw new Error('账号或密码错误')
    },
    async register() {
      return null
    }
  })
  const result = await auth.login('xiaobao', 'bad')
  assert.equal(result.ok, false)
  assert.equal(result.message, '账号或密码错误')
})
