'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MODULES_DIR = path.join(ROOT, 'public', 'js', 'modules');
const TEST_PORT = 3912;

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

describe('Stage 5: Finance (Expenses Only) & Settings', () => {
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

  it('computeFinanceStats prevents float drift and enforces budget thresholds', async () => {
    const { computeFinanceStats, groupExpensesByDay } = await import(
      pathToFileURL(path.join(MODULES_DIR, 'finance.js')).href
    );

    const expenses = [
      { id: '1', date: '2026-12-28', amount: 0.1, category: '餐饮', createdAt: '2026-12-28T01:00:00Z' },
      { id: '2', date: '2026-12-28', amount: 0.2, category: '餐饮', createdAt: '2026-12-28T02:00:00Z' },
      { id: '3', date: '2026-12-27', amount: 100, category: '交通', createdAt: '2026-12-27T01:00:00Z' },
      { id: '4', date: '2026-11-15', amount: 999, category: '日用', createdAt: '2026-11-15T01:00:00Z' },
    ];

    const ok = computeFinanceStats(expenses, '2026-12-28', '2026-12', 200);
    assert.equal(ok.todayTotal, 0.3);
    assert.equal(ok.monthTotal, 100.3);
    assert.equal(ok.budgetLeft, 99.7);
    assert.equal(ok.budgetBarClass, 'success');
    const catSum = Math.round(ok.catRows.reduce((a, [, v]) => a + v, 0) * 100) / 100;
    assert.equal(catSum, ok.monthTotal);
    assert.deepEqual(ok.catRows.map(([k]) => k), ['交通', '餐饮']); // sorted descending

    const warn = computeFinanceStats([{ date: '2026-12-28', amount: 85 }], '2026-12-28', '2026-12', 100);
    assert.equal(warn.budgetBarClass, 'warning');
    const danger = computeFinanceStats([{ date: '2026-12-28', amount: 120 }], '2026-12-28', '2026-12', 100);
    assert.equal(danger.budgetBarClass, 'danger');
    assert.equal(danger.budgetLeft, -20);
    const unlimited = computeFinanceStats([{ date: '2026-12-28', amount: 500 }], '2026-12-28', '2026-12', 0);
    assert.equal(unlimited.budgetPct, 0);
    assert.equal(unlimited.budgetBarClass, 'success');

    const groups = groupExpensesByDay(ok.monthExpenses, '2026-12-28');
    assert.deepEqual(groups.map((g) => g.dateStr), ['2026-12-28', '2026-12-27']);
    assert.equal(groups[0].daySum, 0.3);
    assert.equal(groups[1].daySum, 100);
    assert.deepEqual(groups[0].items.map((x) => x.id), ['2', '1']); // newest createdAt first
  });

  it('strictly enforces expenses-only scope in finance.js and overview.js', () => {
    const finSrc = fs.readFileSync(path.join(MODULES_DIR, 'finance.js'), 'utf8');
    const ovSrc = fs.readFileSync(path.join(MODULES_DIR, 'overview.js'), 'utf8');
    for (const forbidden of ['总收入', '总结余', '净收入', '账户余额']) {
      assert.ok(!finSrc.includes(forbidden), `finance.js must not contain ${forbidden}`);
      assert.ok(!ovSrc.includes(forbidden), `overview.js must not contain ${forbidden}`);
    }
  });

  it('buildImportPreview and removeTagFromList work accurately for 6 modules', async () => {
    const { buildImportPreview, removeTagFromList } = await import(
      pathToFileURL(path.join(MODULES_DIR, 'settings.js')).href
    );
    const preview = buildImportPreview({
      memos: [{ id: '1' }],
      today: { days: { '2026-12-28': {}, '2026-12-27': {} } },
      fitness: { logs: [{ id: 'f1' }] },
      diet: { days: { '2026-12-28': {} }, recipes: [{ id: 'r1' }, { id: 'r2' }] },
      finance: { expenses: [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }] },
    });
    assert.match(preview, /快速备忘：1 条/);
    assert.match(preview, /今日计划：2 天/);
    assert.match(preview, /健身日志：1 条/);
    assert.match(preview, /食谱 2 条/);
    assert.match(preview, /日常支出：3 笔/);
    assert.ok(!/自媒体|开发|咨询/.test(preview));

    assert.deepEqual(removeTagFromList(['餐饮'], '餐饮'), { ok: false, list: ['餐饮'] });
    assert.deepEqual(removeTagFromList(['餐饮', '交通'], '餐饮'), { ok: true, list: ['交通'] });

    const settingsSrc = fs.readFileSync(path.join(MODULES_DIR, 'settings.js'), 'utf8');
    assert.ok(settingsSrc.includes('自定义常用分类与支付方式'));
    assert.ok(!settingsSrc.includes('平台标签'));
  });

  it('persists custom finance settings and expense backup/restore end-to-end', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-s5-'));
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc._exited = false;
    proc.once('exit', () => { proc._exited = true; });
    await waitForHealth(TEST_PORT);
    const base = `http://127.0.0.1:${TEST_PORT}`;

    await fetch(`${base}/api/section/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: 'dark',
        dailyWaterGoal: 10,
        monthlyExpenseBudget: 1500,
        expenseCategories: ['咖啡', '三餐', '交通'],
        paymentMethods: ['微信支付', '现金'],
      }),
    });
    await fetch(`${base}/api/section/finance`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expenses: [{ id: 'e1', date: '2026-12-28', amount: 18.5, category: '咖啡', paymentMethod: '微信支付', note: '美式' }],
      }),
    });

    const exported = await (await fetch(`${base}/api/export`)).json();
    assert.equal(exported.finance.expenses[0].category, '咖啡');
    assert.equal(exported.settings.monthlyExpenseBudget, 1500);

    await fetch(`${base}/api/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'empty' }),
    });
    const imp = await (await fetch(`${base}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exported),
    })).json();
    assert.equal(imp.ok, true);
    assert.equal(imp.data.finance.expenses[0].amount, 18.5);
    assert.deepEqual(imp.data.settings.expenseCategories, ['咖啡', '三餐', '交通']);
  });
});
