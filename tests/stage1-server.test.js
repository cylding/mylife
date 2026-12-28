'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SERVER_JS = path.join(ROOT, 'server.js');
const BASE_PORT = 3901;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getLocalDateStr(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

async function waitForHealth(port, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch (_) {
      // retry
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Server on port ${port} did not become healthy in time`);
}

function spawnServer(port, dataDir) {
  const proc = spawn(process.execPath, [SERVER_JS], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc._exited = false;
  proc.once('exit', () => {
    proc._exited = true;
  });
  return proc;
}

async function stopProc(proc) {
  if (!proc || proc._exited || proc.exitCode !== null || proc.signalCode !== null) return;
  await new Promise((resolve) => {
    proc.once('exit', resolve);
    proc.kill();
  });
}

describe('Stage 1: Local Server & Persistence', () => {
  const activeProcs = [];
  const tempDirs = [];

  function makeTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-s1-'));
    tempDirs.push(dir);
    return dir;
  }

  async function boot(port, dataDir) {
    const p = spawnServer(port, dataDir);
    activeProcs.push(p);
    await waitForHealth(port);
    return p;
  }

  afterEach(async () => {
    while (activeProcs.length) {
      await stopProc(activeProcs.pop());
    }
    while (tempDirs.length) {
      fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
    }
  });

  it('serves static assets, initial 6-module schema, and blocks path traversal', async () => {
    const port = BASE_PORT;
    const dir = makeTempDir();
    await boot(port, dir);
    const base = `http://127.0.0.1:${port}`;

    for (const route of ['/api/health', '/', '/styles/app.css', '/js/app.js', '/api/meta']) {
      const r = await fetch(`${base}${route}`);
      assert.equal(r.status, 200, `${route} should return 200`);
    }

    const traversal = await fetch(`${base}/..%2Fserver.js`);
    assert.ok(traversal.status === 403 || traversal.status === 404, `expected 403/404, got ${traversal.status}`);
    const traversalText = await traversal.text();
    assert.ok(!traversalText.includes('createServer'), 'must not leak server.js');

    const data = await (await fetch(`${base}/api/data`)).json();
    assert.deepEqual(
      Object.keys(data).sort(),
      ['diet', 'finance', 'fitness', 'memos', 'meta', 'settings', 'today'],
    );
    assert.equal(data.settings.mediaPlatforms, undefined);
    assert.equal(data.settings.mediaFormats, undefined);
    assert.deepEqual(
      Object.keys(data.settings).sort(),
      ['dailyWaterGoal', 'expenseCategories', 'monthlyExpenseBudget', 'paymentMethods', 'theme'],
    );
  });

  it('validates section keys and payload shapes strictly', async () => {
    const port = BASE_PORT + 1;
    const dir = makeTempDir();
    await boot(port, dir);
    const base = `http://127.0.0.1:${port}`;

    const put = (key, body) =>
      fetch(`${base}/api/section/${key}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    for (const badKey of ['invalid', 'media', 'dev', 'consulting']) {
      const r = await put(badKey, {});
      assert.equal(r.status, 400, `${badKey} should be rejected with 400`);
    }

    // Malformed payload shapes for each valid key
    assert.equal((await put('memos', { not: 'array' })).status, 400);
    assert.equal((await put('today', { days: [] })).status, 400);
    assert.equal((await put('fitness', { weeklyPlan: {}, logs: 'bad', weights: [] })).status, 400);
    assert.equal((await put('diet', { days: 'bad', recipes: [] })).status, 400);
    assert.equal((await put('finance', { expenses: {} })).status, 400);
    assert.equal((await put('settings', [])).status, 400);
  });

  it('persists all 6 slices across full server restart and strips legacy settings keys', async () => {
    const port = BASE_PORT + 2;
    const dir = makeTempDir();
    const p1 = await boot(port, dir);
    const base = `http://127.0.0.1:${port}`;

    const sections = {
      memos: [{ id: 'm1', text: '重启保留备忘', pinned: true, archived: false }],
      today: { days: { '2026-12-28': { tasks: [{ id: 't1', title: '完成测试', done: true }], reflection: '顺利' } } },
      fitness: {
        weeklyPlan: { '1': { label: '胸肩', type: 'strength', note: '复合优先' } },
        logs: [{ id: 'fl1', date: '2026-12-28', title: '上肢', type: 'strength', durationMin: 50, exercises: [] }],
        weights: [{ id: 'w1', date: '2026-12-28', weightKg: 70.5, note: '晨起' }],
      },
      diet: { days: { '2026-12-28': { waterCups: 7, meals: {} } }, recipes: [{ id: 'r1', name: '燕麦碗', mealType: 'breakfast' }] },
      finance: { expenses: [{ id: 'e1', date: '2026-12-28', amount: 35.8, category: '餐饮', paymentMethod: '微信支付', note: '午饭' }] },
      settings: {
        theme: 'dark',
        dailyWaterGoal: 9,
        monthlyExpenseBudget: 2800,
        expenseCategories: ['餐饮', '交通'],
        paymentMethods: ['微信支付'],
        mediaPlatforms: ['小红书'],
        mediaFormats: ['图文'],
      },
    };

    for (const [k, v] of Object.entries(sections)) {
      const r = await fetch(`${base}/api/section/${k}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(v),
      });
      assert.equal(r.status, 200);
    }

    await stopProc(p1);
    await boot(port, dir);

    const loaded = await (await fetch(`${base}/api/data`)).json();
    assert.equal(loaded.memos[0].text, '重启保留备忘');
    assert.equal(loaded.today.days['2026-12-28'].reflection, '顺利');
    assert.equal(loaded.fitness.weights[0].weightKg, 70.5);
    assert.equal(loaded.diet.days['2026-12-28'].waterCups, 7);
    assert.equal(loaded.finance.expenses[0].amount, 35.8);
    assert.equal(loaded.settings.theme, 'dark');
    assert.equal(loaded.settings.mediaPlatforms, undefined, 'legacy mediaPlatforms must be stripped');
    assert.equal(loaded.settings.mediaFormats, undefined, 'legacy mediaFormats must be stripped');
  });

  it('creates local-date daily auto-backup and prunes beyond latest 30 snapshots', async () => {
    const port = BASE_PORT + 3;
    const dir = makeTempDir();
    const backupsDir = path.join(dir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });

    // Seed 35 old auto-backup files (older than today)
    for (let i = 1; i <= 35; i++) {
      const d = `2025-01-${pad2(Math.min(28, i))}`;
      const fname = i <= 28 ? `auto-${d}.json` : `auto-2025-02-${pad2(i - 28)}.json`;
      fs.writeFileSync(path.join(backupsDir, fname), '{}', 'utf8');
    }

    await boot(port, dir);
    const base = `http://127.0.0.1:${port}`;
    const todayAuto = `auto-${getLocalDateStr()}.json`;
    assert.ok(fs.existsSync(path.join(backupsDir, todayAuto)), 'today auto-backup must exist');

    const remainingAutos = fs
      .readdirSync(backupsDir)
      .filter((n) => /^auto-\d{4}-\d{2}-\d{2}\.json$/.test(n))
      .sort();
    assert.equal(remainingAutos.length, 30, 'should prune auto-backups to latest 30');
    assert.ok(remainingAutos.includes(todayAuto), 'newest auto-backup must be kept');
    assert.ok(!remainingAutos.includes('auto-2025-01-01.json'), 'oldest auto-backup must be pruned');
    // Confirm meta lists them
    const meta = await (await fetch(`${base}/api/meta`)).json();
    assert.ok(meta.backups.some((b) => b.filename === todayAuto));
  });

  it('recovers cleanly from corrupt mylife-data.json and saves corrupt copy', async () => {
    const port = BASE_PORT + 4;
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'mylife-data.json'), '{broken-json', 'utf8');

    await boot(port, dir);
    const base = `http://127.0.0.1:${port}`;
    const data = await (await fetch(`${base}/api/data`)).json();
    assert.ok(Array.isArray(data.memos));
    assert.ok(Array.isArray(data.finance.expenses));

    const corruptFiles = fs.readdirSync(path.join(dir, 'backups')).filter((n) => n.startsWith('corrupt-'));
    assert.equal(corruptFiles.length, 1, 'should preserve corrupt backup copy');
    assert.equal(fs.readFileSync(path.join(dir, 'backups', corruptFiles[0]), 'utf8'), '{broken-json');
  });

  it('handles export, validated import, snapshot restore, reset, and EADDRINUSE exit 0', async () => {
    const port = BASE_PORT + 5;
    const dir = makeTempDir();
    await boot(port, dir);
    const base = `http://127.0.0.1:${port}`;

    // Export header & JSON
    const expRes = await fetch(`${base}/api/export`);
    assert.equal(expRes.status, 200);
    assert.match(expRes.headers.get('content-disposition') || '', /attachment; filename="mylife-backup-\d{4}-\d{2}-\d{2}\.json"/);

    // Seed real memo first
    await fetch(`${base}/api/section/memos`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: 'orig', text: '原始备忘', pinned: false, archived: false }]),
    });

    // Reject unrelated JSON import without overwriting existing memo
    const badImport = await fetch(`${base}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ randomKey: 123 }),
    });
    assert.equal(badImport.status, 400);
    const stillOrig = await (await fetch(`${base}/api/data`)).json();
    assert.equal(stillOrig.memos[0].text, '原始备忘');

    // Valid import containing legacy keys strips legacy keys and saves pre-restore snapshot
    const goodImport = await (await fetch(`${base}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memos: [{ id: 'imp', text: '导入备忘', pinned: false, archived: false }],
        media: { items: [{ id: 'legacy' }] },
        settings: { theme: 'light', mediaPlatforms: ['B站'] },
      }),
    })).json();
    assert.equal(goodImport.ok, true);
    assert.ok(goodImport.safetyBackup.startsWith('pre-restore-'));
    assert.equal(goodImport.data.memos[0].text, '导入备忘');
    assert.equal(goodImport.data.media, undefined);
    assert.equal(goodImport.data.settings.mediaPlatforms, undefined);

    // Path traversal blocked on restore
    const badRestore = await fetch(`${base}/api/backups/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: '../mylife-data.json' }),
    });
    assert.equal(badRestore.status, 400);

    // Restore back to pre-restore snapshot
    const restored = await (await fetch(`${base}/api/backups/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: goodImport.safetyBackup }),
    })).json();
    assert.equal(restored.ok, true);
    assert.equal(restored.data.memos[0].text, '原始备忘');

    // Reset demo then empty (both create pre-reset backups)
    const demo = await (await fetch(`${base}/api/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'demo' }),
    })).json();
    assert.equal(demo.ok, true);
    assert.ok(demo.safetyBackup.startsWith('pre-reset-'));
    assert.ok(demo.data.finance.expenses.length > 0);
    assert.equal(demo.data.media, undefined);

    const empty = await (await fetch(`${base}/api/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'empty' }),
    })).json();
    assert.equal(empty.ok, true);
    assert.equal(empty.data.memos.length, 0);

    // Starting a second instance on the same port should detect healthy server and exit 0
    const dup = spawnServer(port, dir);
    const exitCode = await new Promise((resolve) => dup.once('exit', resolve));
    assert.equal(exitCode, 0, 'duplicate healthy MyLife server should exit 0');
  });
});
