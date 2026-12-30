<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { loggedIn } from '../session'

const router = useRouter()
const username = ref('')
const password = ref('')
const registering = ref(false)
const pending = ref(false)
const error = ref('')

/**
 * @returns {Promise<void>}
 */
async function submit() {
  error.value = ''
  if (!window.omni) {
    error.value = '请用 Omni Mate 桌面程序打开'
    return
  }
  pending.value = true
  try {
    const result = registering.value
      ? await window.omni.register(username.value, password.value)
      : await window.omni.login(username.value, password.value)
    if (!result.ok) {
      error.value = result.message || '没有进入'
      return
    }
    loggedIn.value = true
    await router.replace({ name: 'stage' })
  } catch (err) {
    error.value = err && err.message ? err.message : '没有进入'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <main class="login">
    <form @submit.prevent="submit">
      <h1>Omni Mate</h1>
      <label>
        <span>账号</span>
        <input v-model="username" autocomplete="username" />
      </label>
      <label>
        <span>密码</span>
        <input v-model="password" type="password" autocomplete="current-password" />
      </label>
      <p v-if="error" class="error">{{ error }}</p>
      <button type="submit" :disabled="pending">{{ registering ? '注册并进入' : '进入' }}</button>
      <button class="text" type="button" @click="registering = !registering">
        {{ registering ? '已有账号，去登录' : '没有账号，注册' }}
      </button>
    </form>
  </main>
</template>
