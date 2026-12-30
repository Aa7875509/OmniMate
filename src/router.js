import { createRouter, createWebHashHistory } from 'vue-router'
import AdoptView from './views/AdoptView.vue'
import LlmSettingsView from './views/LlmSettingsView.vue'
import SettingsView from './views/SettingsView.vue'
import StageView from './views/StageView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'stage', component: StageView },
    { path: '/adopt', name: 'adopt', component: AdoptView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/llm-settings', name: 'llm-settings', component: LlmSettingsView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
