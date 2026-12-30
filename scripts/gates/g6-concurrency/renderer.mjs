import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';

async function run() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.1, 20);
  camera.position.set(0, 1.35, 2.2);
  camera.lookAt(0, 1.25, 0);
  scene.add(new THREE.AmbientLight(0xfff3e8, 0.85));
  const dl = new THREE.DirectionalLight(0xffffff, 1.2);
  dl.position.set(1, 2, 2);
  scene.add(dl);

  const loader = new GLTFLoader();
  loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.loadAsync('/model.vrm');
  const vrm = gltf.userData.vrm;
  scene.add(vrm.scene);

  let prev = performance.now();
  let secStart = prev;
  let framesInSec = 0;

  function tick(now) {
    const dtSec = Math.min((now - prev) / 1000, 0.1);
    prev = now;
    if (vrm.expressionManager) {
      vrm.expressionManager.setValue('aa', Math.abs(Math.sin(now * 0.008)) * 0.7);
    }
    vrm.update(dtSec);
    renderer.render(scene, camera);

    framesInSec++;
    if (now - secStart >= 500) {
      const fps = (framesInSec * 1000) / (now - secStart);
      window.g6Api.sendFps(Number(fps.toFixed(1)));
      framesInSec = 0;
      secStart = now;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

run();
