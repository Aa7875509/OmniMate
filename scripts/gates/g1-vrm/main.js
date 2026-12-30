const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const GATES_NM = path.resolve(__dirname, '../node_modules');
const ROOT_NM = path.resolve(ROOT, 'node_modules');
const MODEL_PATH = process.env.VRM_PATH
  ? path.resolve(process.env.VRM_PATH)
  : path.resolve(ROOT, 'models/gate-test/VRM1_Constraint_Twist_Sample.vrm');
const OUT_PATH = process.env.G1_OUT_PATH
  ? path.resolve(process.env.G1_OUT_PATH)
  : path.resolve(ROOT, 'models/gate-test/g1-result.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.vrm': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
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
        res.end('Not found: ' + urlPath);
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

app.whenReady().then(async () => {
  const { server, port } = await startStaticServer();
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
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

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  let clickThroughToggles = [];
  ipcMain.handle('g1:setIgnoreMouseEvents', (_ev, ignore) => {
    const t0 = performance.now();
    win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
    const dt = performance.now() - t0;
    clickThroughToggles.push({ ignore: Boolean(ignore), latencyMs: Number(dt.toFixed(3)) });
    return { ok: true, latencyMs: dt };
  });

  ipcMain.handle('g1:report', (_ev, report) => {
    const full = {
      gate: 'G1',
      platform: process.platform,
      arch: process.arch,
      electronVersion: process.versions.electron,
      windowSize: win.getSize(),
      clickThroughToggles,
      ...report,
    };
    fs.writeFileSync(OUT_PATH, JSON.stringify(full, null, 2));
    console.log('[G1 RESULT]', JSON.stringify(full, null, 2));
    setTimeout(() => {
      server.close();
      app.quit();
    }, 200);
    return { ok: true };
  });

  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 2) console.error('[G1 renderer]', msg);
  });

  await win.loadURL(`http://127.0.0.1:${port}/index.html`);

  setTimeout(() => {
    console.error('[G1] Timeout waiting for report');
    server.close();
    app.exit(1);
  }, 30000);
});
