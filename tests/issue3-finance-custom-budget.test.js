'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FINANCE_JS = path.join(ROOT, 'public', 'js', 'modules', 'finance.js');
const TEST_PORT = 3923;

async function waitForHealth(port) {
  const start = Date.now();
  while (Date.now() - start < 5000) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch (_) {
      // retry
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('Server startup timeout');
}

describe('Issue 3: Finance Custom Monthly Budget', () => {
  let proc = null;
  let tmpDir = null;

  afterEach(async () => {
    if (proc && !proc._exited && proc.exitCode === null && proc.signalCode === null) {
      await new Promise((resolve) => {
        proc.once('exit', resolve);
        proc.kill();
      });
    }
    proc = null;
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it('sanitizeBudgetAmount validates zero, integers, decimals, and rejects invalid input', async () => {
    const { sanitizeBudgetAmount, computeFinanceStats } = await import(pathToFileURL(FINANCE_JS).href);

    assert.deepEqual(sanitizeBudgetAmount('0'), { ok: true, value: 0 });
    assert.deepEqual(sanitizeBudgetAmount('1888'), { ok: true, value: 1888 });
    assert.deepEqual(sanitizeBudgetAmount('1888.567'), { ok: true, value: 1888.57 });
    assert.equal(sanitizeBudgetAmount('-100').ok, false);
    assert.equal(sanitizeBudgetAmount('').ok, false);
    assert.equal(sanitizeBudgetAmount('abc').ok, false);

    const custom = computeFinanceStats([{ date: '2026-12-28', amount: 1000 }], '2026-12-28', '2026-12', 1234.56);
    assert.equal(custom.budget, 1234.56);
    assert.equal(custom.budgetLeft, 234.56);
    assert.equal(custom.budgetBarClass, 'warning'); // 81%

    const off = computeFinanceStats([{ date: '2026-12-28', amount: 1000 }], '2026-12-28', '2026-12', 0);
    assert.equal(off.budget, 0);
    assert.equal(off.budgetPct, 0);
  });

  it('exposes #fin-edit-budget-btn and modal form directly on the finance page', () => {
    const src = fs.readFileSync(FINANCE_JS, 'utf8');
    assert.ok(src.includes('id="fin-edit-budget-btn"'));
    assert.ok(src.includes('id="fin-budget-form"'));
  });

  it('persists arbitrary decimal and zero custom monthlyExpenseBudget via server', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-i3-'));
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc._exited = false;
    proc.once('exit', () => { proc._exited = true; });
    await waitForHealth(TEST_PORT);
    const base = `http://127.0.0.1:${TEST_PORT}`;

    const s1 = await (await fetch(`${base}/api/data`)).json();
    assert.equal((await fetch(`${base}/api/section/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...s1.settings, monthlyExpenseBudget: 2450.75 }),
    })).status, 200);
    const r1 = await (await fetch(`${base}/api/data`)).json();
    assert.equal(r1.settings.monthlyExpenseBudget, 2450.75);

    assert.equal((await fetch(`${base}/api/section/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...r1.settings, monthlyExpenseBudget: 0 }),
    })).status, 200);
    const r2 = await (await fetch(`${base}/api/data`)).json();
    assert.equal(r2.settings.monthlyExpenseBudget, 0);
  });
});
