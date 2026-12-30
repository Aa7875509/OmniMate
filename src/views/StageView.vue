<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import * as THREE from 'three'

const host = ref(null)
let frame = 0
let renderer = null

/**
 * 登录后的舞台。没有设置面板。
 */
function mountStage() {
  const root = host.value
  if (!root) return () => {}
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#120d12')
  scene.fog = new THREE.Fog('#120d12', 6, 16)

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40)
  camera.position.set(0, 1.35, 4.2)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  root.appendChild(renderer.domElement)

  scene.add(new THREE.AmbientLight('#ffd7c2', 0.55))
  const key = new THREE.SpotLight('#fff1e4', 8, 18, Math.PI / 5, 0.4)
  key.position.set(1.6, 4.2, 2.4)
  scene.add(key)
  const rim = new THREE.DirectionalLight('#ff8aa0', 1.4)
  rim.position.set(-2.4, 2.2, -1.6)
  scene.add(rim)

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 48),
    new THREE.MeshStandardMaterial({ color: '#241820', roughness: 0.72, metalness: 0.08 })
  )
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  const figure = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({ color: '#f0c2ae', roughness: 0.45 })
  const cloth = new THREE.MeshStandardMaterial({ color: '#c23b55', roughness: 0.4 })
  const hairMat = new THREE.MeshStandardMaterial({ color: '#2a160f', roughness: 0.55 })

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.72, 8, 16), cloth)
  body.position.y = 1.05
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 24), skin)
  head.position.y = 1.78
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 24), hairMat)
  hair.scale.set(1, 1.15, 1.05)
  hair.position.set(0, 1.9, -0.02)
  figure.add(body, head, hair)
  scene.add(figure)

  /**
   * @returns {void}
   */
  function fit() {
    const width = root.clientWidth || window.innerWidth
    const height = root.clientHeight || window.innerHeight
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
  }

  /**
   * @param {number} now
   */
  function tick(now) {
    const t = now * 0.001
    figure.position.y = Math.sin(t * 1.4) * 0.03
    figure.rotation.y = Math.sin(t * 0.35) * 0.18
    renderer.render(scene, camera)
    frame = requestAnimationFrame(tick)
  }

  fit()
  window.addEventListener('resize', fit)
  frame = requestAnimationFrame(tick)

  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', fit)
    renderer.dispose()
    if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement)
    renderer = null
  }
}

let teardown = () => {}

onMounted(() => {
  teardown = mountStage()
})

onUnmounted(() => {
  teardown()
})
</script>

<template>
  <div ref="host" class="stage"></div>
</template>
