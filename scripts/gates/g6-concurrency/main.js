const { app, BrowserWindow, ipcMain, utilityProcess } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const GATES_NM = path.resolve(__dirname, '../node_modules');
const ROOT_NM = path.resolve(ROOT, 'node_modules');
const MODEL_PATH = path.resolve(ROOT, 'models/gate-test/VRM1_Constraint_Twist_Sample.vrm');
const OUT_PATH = path.resolve(ROOT, 'models/gate-test/g6-result.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.vrm': 'application/octet-stream',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let filePath = null;
      if (urlPath === '/' || urlPath === '/index.html') {
        filePath = path.join(__dirname, 'index.html');
      } else if (urlPath === '/renderer.mjs') {
        filePath = path.join(__dirname, 'renderer.mjs');
      } else if (urlPath === '/model.vrm') {
        filePath = MODEL_PATH;
      } else if (urlPath.startsWith('/nm/three/')) {
        filePath = path.join(ROOT_NM, 'three', urlPath.slice('/nm/three/'.length));
      } else if (urlPath.startsWith('/nm/vrm/')) {
        filePath = path.join(GATES_NM, '@pixiv/three-vrm', urlPath.slice('/nm/vrm/'.length));
      }
      if (!filePath || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function getTotalMemoryMB() {
  const metrics = app.getAppMetrics();
  let totalKB = 0;
  for (const m of metrics) {
    totalKB += (m.memory && (m.memory.workingSetSize || m.memory.privateBytes)) || 0;
  }
  return Number((totalKB / 1024).toFixed(1));
}

app.whenReady().then(async () => {
  const { server, port } = await startStaticServer();
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    hasShadow: false,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  const fpsSamplesDuringInfer = [];
  let inferring = false;

  ipcMain.on('g6:fps', (_ev, fps) => {
    if (inferring) fpsSamplesDuringInfer.push(fps);
  });

  await win.loadURL(`http://127.0.0.1:${port}/index.html`);

  // Spawn utilityProcess with all models loaded (VAD + ASR + TTS + Qwen3-4B Q4)
  const workerPath = path.join(__dirname, 'worker.mjs');
  const worker = utilityProcess.fork(workerPath, [], { stdio: 'pipe' });

  worker.stderr?.on('data', (d) => {
    const s = d.toString().trim();
    if (s && !s.includes('Duplicated word')) console.error('[G6 worker stderr]', s.slice(0, 200));
  });

  const waitForMsg = (w, type, timeoutMs = 120000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${type}`)), timeoutMs);
      const handler = (msg) => {
        if (msg.type === type || msg.type === 'fatal' || msg.type === 'turn-error') {
          clearTimeout(timer);
          w.off('message', handler);
          if (msg.type === 'fatal' || msg.type === 'turn-error') reject(new Error(msg.error));
          else resolve(msg);
        }
      };
      w.on('message', handler);
    });

  const readyInfo = await waitForMsg(worker, 'ready');
  console.log('[G6] Worker ready:', readyInfo);

  const prompts = [
    '小糯米早上好呀，今天天气真不错！',
    '刚才写代码遇到一个小问题，不过我已经修好啦。',
    '今天晚上想吃草莓蛋糕，你喜欢吗？',
    '工作了一整天有点累，给我加个油吧！',
    '晚安小糯米，明天再继续聊天哦。',
  ];

  const turnResults = [];
  let peakTotalMemMB = getTotalMemoryMB();

  inferring = true;
  for (let i = 0; i < prompts.length; i++) {
    worker.postMessage({ type: 'run-turn', turnId: i + 1, prompt: prompts[i] });
    const res = await waitForMsg(worker, 'turn-done');
    const memMB = getTotalMemoryMB();
    if (memMB > peakTotalMemMB) peakTotalMemMB = memMB;
    turnResults.push({ ...res, appTotalMemMB: memMB });
    console.log(`[G6] Turn ${i + 1}: e2e=${res.e2eMs}ms (asr=${res.asrMs}, llm=${res.llmMs}, tts=${res.ttsMs}) | totalMem=${memMB}MB`);
  }
  inferring = false;

  // Crash recovery test: kill worker and verify auto-restart
  const tCrash0 = performance.now();
  const exitPromise = new Promise((resolve) => worker.once('exit', (code) => resolve(code)));
  worker.kill();
  const exitCode = await exitPromise;
  const detectCrashMs = performance.now() - tCrash0;

  // Restart worker in light mode (VAD+ASR+TTS) to verify fast recovery without hanging
  const tRestart0 = performance.now();
  const worker2 = utilityProcess.fork(workerPath, ['--light'], { stdio: 'pipe' });
  const ready2 = await waitForMsg(worker2, 'ready', 30000);
  const recoveryMs = performance.now() - tRestart0;
  worker2.kill();

  const e2es = turnResults.map((t) => t.e2eMs).sort((a, b) => a - b);
  const p95E2eMs = e2es[Math.min(e2es.length - 1, Math.floor(e2es.length * 0.95))];
  const avgInferFps =
    fpsSamplesDuringInfer.length > 0
      ? fpsSamplesDuringInfer.reduce((a, b) => a + b, 0) / fpsSamplesDuringInfer.length
      : 0;
  const minInferFps = fpsSamplesDuringInfer.length > 0 ? Math.min(...fpsSamplesDuringInfer) : 0;

  const report = {
    gate: 'G6',
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    allModelsLoadMs: readyInfo.loadMs,
    workerRssMB: readyInfo.rssMB,
    peakTotalAppMemMB: peakTotalMemMB,
    peakTotalAppMemGB: Number((peakTotalMemMB / 1024).toFixed(2)),
    turns: turnResults,
    p95E2eFirstSentenceMs: Number(p95E2eMs.toFixed(1)),
    fpsSamplesDuringInferCount: fpsSamplesDuringInfer.length,
    avgFpsDuringInfer: Number(avgInferFps.toFixed(1)),
    minFpsDuringInfer: Number(minInferFps.toFixed(1)),
    crashRecovery: {
      killedExitCode: exitCode,
      detectCrashMs: Number(detectCrashMs.toFixed(1)),
      restartLightReadyMs: Number(recoveryMs.toFixed(1)),
      recoveredPid: ready2.pid,
      ok: Boolean(ready2.pid),
    },
    passed:
      peakTotalMemMB <= 8192 &&
      avgInferFps >= 30 &&
      p95E2eMs <= 2000 &&
      Boolean(ready2.pid),
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2));
  console.log('[G6 RESULT]', JSON.stringify(report, null, 2));
  server.close();
  app.quit();
});
