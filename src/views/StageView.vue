<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Mochi2DStage from '../components/Mochi2DStage.vue'

const router = useRouter()
const cornerHovered = ref(false)
const confirmingQuit = ref(false)

function setQuitBtnHit(hit) {
  if (!cornerHovered.value && !confirmingQuit.value && hit) return
  if (window.omni && typeof window.omni.setIgnoreMouseEvents === 'function') {
    window.omni.setIgnoreMouseEvents(!hit)
  }
}

watch(confirmingQuit, (open) => {
  if (window.omni && typeof window.omni.setModalOpen === 'function') {
    window.omni.setModalOpen(Boolean(open))
  }
})

function requestQuit() {
  confirmingQuit.value = true
}

function cancelQuit() {
  confirmingQuit.value = false
}

async function confirmQuit() {
  confirmingQuit.value = false
  if (window.omni && typeof window.omni.quitApp === 'function') {
    await window.omni.quitApp()
  }
}

/**
 * @param {KeyboardEvent} event
 */
function handleKeydown(event) {
  if (event.key === 'Escape' && confirmingQuit.value) {
    cancelQuit()
  }
}

let offCornerHover = () => {}

onMounted(async () => {
  window.addEventListener('keydown', handleKeydown)
  if (window.omni && typeof window.omni.onCornerHover === 'function') {
    offCornerHover = window.omni.onCornerHover((hovered) => {
      cornerHovered.value = hovered
    })
  }
  if (window.omni && typeof window.omni.getBootstrapState === 'function') {
    try {
      const boot = await window.omni.getBootstrapState()
      if (boot && boot.status === 'unadopted') {
        await router.replace('/adopt')
      }
    } catch {
      // ignore
    }
  }
})

onUnmounted(() => {
  offCornerHover()
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div class="stage">
    <Mochi2DStage />

    <div
      class="quit-zone"
      @mouseenter="cornerHovered = true"
      @mouseleave="cornerHovered = false"
    >
      <button
        type="button"
        class="quit-trigger"
        :class="{ visible: cornerHovered || confirmingQuit }"
        aria-label="退出 Omni Mate"
        title="退出"
        @mouseenter="setQuitBtnHit(true)"
        @mouseleave="setQuitBtnHit(false)"
        @click="requestQuit"
      >
        ×
      </button>
    </div>

    <div v-if="confirmingQuit" class="quit-dialog-mask" @click.self="cancelQuit">
      <div class="quit-dialog" role="dialog" aria-modal="true" aria-label="确认退出">
        <p class="quit-dialog-title">确定要退出 Omni Mate 吗？</p>
        <div class="quit-dialog-actions">
          <button type="button" class="quit-dialog-btn cancel" @click="cancelQuit">取消</button>
          <button type="button" class="quit-dialog-btn confirm" @click="confirmQuit">确认退出</button>
        </div>
      </div>
    </div>
  </div>
</template>
