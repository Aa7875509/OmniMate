import { createRouter, createWebHashHistory } from 'vue-router'
import { loggedIn } from './session'
import LoginView from './views/LoginView.vue'
import StageView from './views/StageView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/login' },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/stage', name: 'stage', component: StageView }
  ]
})

router.beforeEach((to) => {
  if (to.name === 'stage' && !loggedIn.value) return { name: 'login' }
  if (to.name === 'login' && loggedIn.value) return { name: 'stage' }
  return true
})
