/**
 * @returns {string}
 */
function apiBase() {
  if (process.env.OMNI_API_BASE) return String(process.env.OMNI_API_BASE).replace(/\/$/, '')
  if (process.env.OMNI_DEV === '1') return 'http://127.0.0.1:3000'
  return 'https://test.vipthree.asia'
}

/**
 * @param {Response} response
 * @returns {Promise<object>}
 */
async function readBody(response) {
  const json = await response.json()
  if (!response.ok || !json || json.code !== 200) {
    const message = json && json.message ? json.message : '后台没有完成这次请求'
    throw new Error(message)
  }
  return json.data
}

/**
 * 主进程访问共用后端。渲染进程不直接请求。
 */
function createOmniClient() {
  const base = apiBase()

  /**
   * @param {string} path
   * @param {object} body
   * @returns {Promise<object>}
   */
  async function post(path, body) {
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    return readBody(response)
  }

  return {
    /**
     * @returns {Promise<object|null>}
     */
    async persona() {
      const response = await fetch(`${base}/v1/omni/persona`)
      return readBody(response)
    },
    /**
     * @param {string} username
     * @param {string} password
     * @returns {Promise<object>}
     */
    login(username, password) {
      return post('/v1/omni/auth/login', { username, password })
    },
    /**
     * @param {string} username
     * @param {string} password
     * @returns {Promise<object>}
     */
    register(username, password) {
      return post('/v1/omni/auth/register', { username, password })
    }
  }
}

module.exports = { apiBase, createOmniClient }
