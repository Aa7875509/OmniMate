import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

async function run() {
  const tStart = performance.now();
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.1, 20);
  camera.position.set(0, 1.35, 2.2);
  camera.lookAt(0, 1.25, 0);

  const ambient = new THREE.AmbientLight(0xfff3e8, 0.85);
  scene.add(ambient);
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
  dirLight.position.set(1, 2, 2);
  scene.add(dirLight);

  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));

  const gltf = await loader.loadAsync('/model.vrm');
  const vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  scene.add(vrm.scene);

  // Auto-frame camera cleanly to model bounding box (works for both 1.20m chibi Mochi & 1.60m standard VRM)
  const box = new THREE.Box3().setFromObject(vrm.scene);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  camera.position.set(center.x, center.y + size.y * 0.05, Math.max(size.y * 1.9, 1.8));
  camera.lookAt(center.x, center.y, center.z);

  const loadMs = performance.now() - tStart;

  // Inspect expressions & SpringBone
  const exprNames = vrm.expressionManager ? vrm.expressionManager.expressions.map((e) => e.expressionName) : [];
  const springJointCount = vrm.springBoneManager ? vrm.springBoneManager.joints.size : 0;

  // Raycaster hit test: center (model body) vs corner (transparent area)
  const raycaster = new THREE.Raycaster();
  const meshes = [];
  vrm.scene.traverse((obj) => {
    if (obj.isMesh) meshes.push(obj);
  });

  // Render once so world matrices are updated
  vrm.update(0.016);
  renderer.render(scene, camera);

  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const centerHits = raycaster.intersectObjects(meshes, true);

  raycaster.setFromCamera(new THREE.Vector2(-0.95, 0.95), camera);
  const cornerHits = raycaster.intersectObjects(meshes, true);

  await window.g1Api.setIgnoreMouseEvents(cornerHits.length === 0);
  await window.g1Api.setIgnoreMouseEvents(centerHits.length === 0);

  // Warmup 30 frames, then measure 180 frames with expressions + lipsync + springbone
  const frameDeltas = [];
  const totalFrames = 210;
  const warmupFrames = 30;
  let frame = 0;
  let prev = performance.now();

  const visemes = ['aa', 'ih', 'ou', 'ee', 'oh'];

  function tick(now) {
    const dt = now - prev;
    prev = now;
    const dtSec = Math.min(dt / 1000, 0.1);

    // Animate lipsync + emotion + head sway (drives SpringBone)
    const phase = frame * 0.12;
    if (vrm.expressionManager) {
      visemes.forEach((v, idx) => {
        const w = idx === Math.floor(frame / 10) % visemes.length ? 0.5 + 0.4 * Math.sin(phase) : 0;
        vrm.expressionManager.setValue(v, Math.max(0, w));
      });
      vrm.expressionManager.setValue('happy', 0.5 + 0.5 * Math.sin(phase * 0.5));
      vrm.expressionManager.setValue('blink', frame % 90 < 4 ? 1.0 : 0.0);
    }
    if (vrm.humanoid) {
      const head = vrm.humanoid.getNormalizedBoneNode('head');
      if (head) {
        head.rotation.y = Math.sin(phase * 0.4) * 0.2;
        head.rotation.z = Math.cos(phase * 0.3) * 0.08;
      }
    }

    vrm.update(dtSec);
    renderer.render(scene, camera);

    if (frame >= warmupFrames) {
      frameDeltas.push(dt);
    }
    frame++;
    if (frame < totalFrames) {
      requestAnimationFrame(tick);
    } else {
      const sorted = [...frameDeltas].sort((a, b) => a - b);
      const avgMs = frameDeltas.reduce((a, b) => a + b, 0) / frameDeltas.length;
      const p95Ms = sorted[Math.floor(sorted.length * 0.95)];
      const p99Ms = sorted[Math.floor(sorted.length * 0.99)];
      const avgFps = 1000 / avgMs;
      const p95Fps = 1000 / p95Ms;

      window.g1Api.report({
        ok: true,
        loadMs: Number(loadMs.toFixed(1)),
        vrmVersion: vrm.meta?.metaVersion || 'unknown',
        vrmName: vrm.meta?.name || 'unknown',
        expressionCount: exprNames.length,
        hasVisemes: visemes.every((v) => exprNames.includes(v)),
        expressionNames: exprNames,
        springJointCount,
        raycastCenterHit: centerHits.length > 0,
        raycastCornerHit: cornerHits.length > 0,
        measuredFrames: frameDeltas.length,
        avgFrameMs: Number(avgMs.toFixed(2)),
        p95FrameMs: Number(p95Ms.toFixed(2)),
        p99FrameMs: Number(p99Ms.toFixed(2)),
        avgFps: Number(avgFps.toFixed(1)),
        p95Fps: Number(p95Fps.toFixed(1)),
        passed: avgFps >= 60 && centerHits.length > 0 && cornerHits.length === 0,
      });
    }
  }

  requestAnimationFrame(tick);
}

run().catch((err) => {
  window.g1Api.report({ ok: false, error: String(err && err.stack ? err.stack : err) });
});
