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
const OVERVIEW_JS = path.join(ROOT, 'public', 'js', 'modules', 'overview.js');
const TEST_PORT = 3924;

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

describe('Issue 4: Finance Expense Type Dropdown & Custom Type', () => {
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

  it('resolveExpenseCategory handles preset, new custom, duplicate custom, and empty custom', async () => {
    const { CUSTOM_CATEGORY_VALUE, resolveExpenseCategory } = await import(pathToFileURL(FINANCE_JS).href);
    const existing = ['餐饮', '交通', '日用'];

    assert.deepEqual(
      resolveExpenseCategory({ selectedCategory: '交通', customCategory: '', existingCategories: existing }),
      { ok: true, category: '交通', added: false, nextCategories: ['餐饮', '交通', '日用'] },
    );

    assert.deepEqual(
      resolveExpenseCategory({ selectedCategory: CUSTOM_CATEGORY_VALUE, customCategory: '  宠物  ', existingCategories: existing }),
      { ok: true, category: '宠物', added: true, nextCategories: ['餐饮', '交通', '日用', '宠物'] },
    );

    assert.deepEqual(
      resolveExpenseCategory({ selectedCategory: CUSTOM_CATEGORY_VALUE, customCategory: '餐饮', existingCategories: existing }),
      { ok: true, category: '餐饮', added: false, nextCategories: ['餐饮', '交通', '日用'] },
    );

    const invalid = resolveExpenseCategory({ selectedCategory: CUSTOM_CATEGORY_VALUE, customCategory: '   ', existingCategories: existing });
    assert.equal(invalid.ok, false);
  });

  it('wires dropdown + custom category input in finance and overview quick expense forms', () => {
    const finSrc = fs.readFileSync(FINANCE_JS, 'utf8');
    const ovSrc = fs.readFileSync(OVERVIEW_JS, 'utf8');
    assert.ok(finSrc.includes('id="fin-category-select"'));
    assert.ok(finSrc.includes('id="fin-custom-category"'));
    assert.ok(finSrc.includes('id="edit-exp-cat-select"'));
    assert.ok(ovSrc.includes('id="quick-exp-cat-select"'));
    assert.ok(ovSrc.includes('CUSTOM_CATEGORY_VALUE'));
  });

  it('persists custom expense category and updated settings.expenseCategories via server', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-i4-'));
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc._exited = false;
    proc.once('exit', () => { proc._exited = true; });
    await waitForHealth(TEST_PORT);
    const base = `http://127.0.0.1:${TEST_PORT}`;

    const initial = await (await fetch(`${base}/api/data`)).json();
    const { resolveExpenseCategory, CUSTOM_CATEGORY_VALUE } = await import(pathToFileURL(FINANCE_JS).href);
    const res = resolveExpenseCategory({
      selectedCategory: CUSTOM_CATEGORY_VALUE,
      customCategory: '咖啡',
      existingCategories: initial.settings.expenseCategories,
    });
    assert.equal(res.added, true);

    await fetch(`${base}/api/section/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...initial.settings, expenseCategories: res.nextCategories }),
    });
    await fetch(`${base}/api/section/finance`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expenses: [{ id: 'e_c', date: '2026-12-29', amount: 22, category: res.category, paymentMethod: '微信支付', note: '拿铁' }],
      }),
    });

    const saved = await (await fetch(`${base}/api/data`)).json();
    assert.ok(saved.settings.expenseCategories.includes('咖啡'));
    assert.equal(saved.finance.expenses[0].category, '咖啡');
  });
});
