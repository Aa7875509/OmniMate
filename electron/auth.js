/**
 * @param {{ login: (username: string, password: string) => Promise<object>, register: (username: string, password: string) => Promise<object> }} client
 */
function createAuth(client) {
  /**
   * @param {'login'|'register'} action
   * @param {unknown} username
   * @param {unknown} password
   */
  async function submit(action, username, password) {
    try {
      const data = await client[action](String(username || ''), String(password || ''))
      const name = data && data.user && data.user.username
      if (!name) return { ok: false, message: '没有进入' }
      return { ok: true, username: name }
    } catch (err) {
      return { ok: false, message: err && err.message ? err.message : '没有进入' }
    }
  }

  return {
    /**
     * @param {unknown} username
     * @param {unknown} password
     */
    login(username, password) {
      return submit('login', username, password)
    },
    /**
     * @param {unknown} username
     * @param {unknown} password
     */
    register(username, password) {
      return submit('register', username, password)
    }
  }
}

module.exports = { createAuth }
