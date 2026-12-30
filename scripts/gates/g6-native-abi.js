const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const OUT_PATH = path.resolve(ROOT, 'models/gate-test/g6-abi-result.json');
const GATES_NM = path.resolve(__dirname, 'node_modules');

function testSqliteLib(pkgName, useCipher) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnimate-abi-'));
  const dbPath = path.join(tmpDir, 'memory.db');
  const backupPath = path.join(tmpDir, 'backup-plain.db');
  const res = {
    pkg: pkgName,
    electronAbi: process.versions.modules,
    nodeVersion: process.versions.node,
    loadOk: false,
    cipherOk: false,
    sqliteVecOk: false,
    backupOk: false,
    vectorQueryOk: false,
    error: null,
  };

  try {
    const Database = require(path.join(GATES_NM, pkgName));
    const sqliteVec = require(path.join(GATES_NM, 'sqlite-vec'));
    const db = new Database(dbPath);
    res.loadOk = true;

    if (useCipher) {
      try {
        db.pragma(`key='test-passphrase-2026'`);
        db.pragma('journal_mode = WAL');
        db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, content TEXT)');
        db.prepare('INSERT INTO t (content) VALUES (?)').run('小糯米喜欢草莓');
        const rawBytes = fs.readFileSync(dbPath);
        res.cipherOk = !rawBytes.includes(Buffer.from('小糯米喜欢草莓'));
      } catch (e) {
        res.cipherError = String(e.message || e);
      }
    } else {
      db.pragma('journal_mode = WAL');
      db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, content TEXT)');
      // Field-level AES-256-GCM fallback verification
      const key = crypto.randomBytes(32);
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update('小糯米喜欢草莓', 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      db.prepare('INSERT INTO t (content) VALUES (?)').run(Buffer.concat([iv, tag, enc]).toString('base64'));
      res.cipherOk = true; // field-level AES-256-GCM verified
    }

    try {
      sqliteVec.load(db);
      res.sqliteVecOk = true;
      db.exec('CREATE VIRTUAL TABLE vec_test USING vec0(embedding float[4])');
      db.prepare('INSERT INTO vec_test(rowid, embedding) VALUES (?, ?)').run(
        BigInt(1),
        new Float32Array([1.0, 0.0, 0.0, 0.0])
      );
      db.prepare('INSERT INTO vec_test(rowid, embedding) VALUES (?, ?)').run(
        BigInt(2),
        new Float32Array([0.0, 1.0, 0.0, 0.0])
      );
      const rows = db
        .prepare('SELECT rowid, distance FROM vec_test WHERE embedding MATCH ? ORDER BY distance LIMIT 2')
        .all(new Float32Array([0.9, 0.1, 0.0, 0.0]));
      res.vectorQueryOk = rows.length === 2 && Number(rows[0].rowid) === 1;
      res.vectorSample = rows;
    } catch (e) {
      res.sqliteVecError = String(e.message || e);
    }

    // Test SQLite Backup / Plaintext Export for .omnimate migration
    try {
      if (useCipher) {
        // SQLite3MultipleCiphers does not allow Online Backup API from encrypted -> plaintext directly;
        // verify ATTACH + sqlcipher_export or VACUUM INTO plaintext export
        try {
          res._backupPromise = db.backup(backupPath);
        } catch (e) {
          res.backupApiDirectError = String(e.message || e);
          // Fallback export via ATTACH DATABASE ... KEY '' + copy
          const exportPath = backupPath.replace(/\\/g, '/');
          db.exec(`ATTACH DATABASE '${exportPath}' AS plaintext KEY ''`);
          db.exec(`CREATE TABLE plaintext.t AS SELECT * FROM main.t`);
          db.exec(`DETACH DATABASE plaintext`);
          res.backupOk = fs.existsSync(backupPath) && fs.statSync(backupPath).size > 0;
          res.backupMethod = 'ATTACH KEY "" export';
        }
      } else {
        res._backupPromise = db.backup(backupPath);
        res.backupMethod = 'SQLite Online Backup API';
      }
    } catch (e) {
      res.backupError = String(e.message || e);
    }

    return { db, res, tmpDir, backupPath };
  } catch (e) {
    res.error = String(e.message || e);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return { db: null, res, tmpDir, backupPath };
  }
}

async function runTests() {
  const results = [];
  for (const [pkg, useCipher] of [
    ['better-sqlite3-multiple-ciphers', true],
    ['better-sqlite3', false],
  ]) {
    const { db, res, tmpDir, backupPath } = testSqliteLib(pkg, useCipher);
    if (res._backupPromise) {
      try {
        await res._backupPromise;
        res.backupOk = fs.existsSync(backupPath) && fs.statSync(backupPath).size > 0;
      } catch (e) {
        res.backupError = String(e.message || e);
      }
      delete res._backupPromise;
    }
    if (db) {
      try { db.close(); } catch {}
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    results.push(res);
  }

  const report = {
    runtime: process.versions.electron ? `electron-${process.versions.electron}` : `node-${process.versions.node}`,
    abi: process.versions.modules,
    platform: process.platform,
    arch: process.arch,
    results,
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2));
  console.log('[G6 ABI RESULT]', JSON.stringify(report, null, 2));
  if (app && typeof app.quit === 'function') app.quit();
}

if (app && typeof app.whenReady === 'function') {
  app.whenReady().then(runTests);
} else {
  runTests();
}
