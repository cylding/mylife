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
const TEST_PORT = 3910;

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

describe('Stage 3: Overview & Today Plan', () => {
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

  it('computeOverviewData aggregates tasks, memos, fitness, diet, and expense-only finance', async () => {
    const { computeOverviewData } = await import(pathToFileURL(path.join(MODULES_DIR, 'overview.js')).href);

    const state = {
      memos: [
        { id: 'm1', text: '普通', pinned: false, archived: false, updatedAt: '2026-12-28T01:00:00Z' },
        { id: 'm2', text: '置顶', pinned: true, archived: false, updatedAt: '2026-12-27T01:00:00Z' },
        { id: 'm3', text: '已归档', pinned: false, archived: true, updatedAt: '2026-12-28T02:00:00Z' },
      ],
      today: {
        days: {
          '2026-12-28': {
            tasks: [
              { id: 't1', title: '已完成', done: true, isFocus: true },
              { id: 't2', title: '未完成普通', done: false, isFocus: false },
              { id: 't3', title: '未完成重点', done: false, isFocus: true },
            ],
          },
        },
      },
      fitness: {
        weeklyPlan: { '1': { label: '上肢力量', type: 'strength' } },
        logs: [{ id: 'l1', date: '2026-12-28' }, { id: 'l2', date: '2026-12-20' }],
        weights: [{ date: '2026-12-25', weightKg: 71.2 }, { date: '2026-12-28', weightKg: 70.6 }],
      },
      diet: {
        days: {
          '2026-12-28': {
            waterCups: 5,
            meals: { breakfast: { checked: true }, lunch: { checked: true }, dinner: { checked: false } },
          },
        },
      },
      finance: {
        expenses: [
          { date: '2026-12-28', amount: 25.1 },
          { date: '2026-12-28', amount: 0.2 },
          { date: '2026-12-10', amount: 2400 },
        ],
      },
      settings: { dailyWaterGoal: 8, monthlyExpenseBudget: 3000 },
    };

    const res = computeOverviewData(state, '2026-12-28', '2026-12');
    assert.equal(res.doneCount, 1);
    assert.equal(res.pct, 33);
    assert.deepEqual(res.tasks.map((t) => t.id), ['t3', 't2', 't1']); // undone focus -> undone normal -> done
    assert.deepEqual(res.activeMemos.map((m) => m.id), ['m2', 'm1']); // pinned first
    assert.equal(res.archivedCount, 1);
    assert.equal(res.weekLogs.length, 1); // only 2026-12-28 is in week 2026-12-28..2027-01-03
    assert.equal(res.todayPlan.label, '上肢力量');
    assert.equal(res.latestWeight.weightKg, 70.6);
    assert.equal(res.waterCups, 5);
    assert.equal(res.waterGoal, 8);
    assert.equal(res.checkedMeals, 2);
    assert.equal(res.todayExpense, 25.3);
    assert.equal(res.monthExpense, 2425.3);
    assert.equal(res.budgetPct, 81);
    assert.equal(res.budgetClass, 'warning');
    assert.equal('income' in res, false);
    assert.equal('balance' in res, false);
  });

  it('rolloverIncompleteTasks moves only undone tasks and preserves notes', async () => {
    const { rolloverIncompleteTasks } = await import(pathToFileURL(path.join(MODULES_DIR, 'today.js')).href);
    const todayData = {
      days: {
        '2026-12-27': {
          tasks: [
            { id: 'y1', title: '完成项', done: true, period: 'morning', priority: 'medium', isFocus: false, note: '' },
            { id: 'y2', title: '遗留无备注', done: false, period: 'afternoon', priority: 'high', isFocus: true, note: '' },
            { id: 'y3', title: '遗留有备注', done: false, period: 'evening', priority: 'low', isFocus: false, note: '记得联系' },
          ],
          reflection: '昨日复盘',
        },
        '2026-12-28': { tasks: [{ id: 't1', title: '今天已有', done: false }], reflection: '' },
      },
    };

    const moved = rolloverIncompleteTasks(todayData, '2026-12-27', '2026-12-28');
    assert.equal(moved, 2);
    assert.deepEqual(todayData.days['2026-12-27'].tasks.map((t) => t.id), ['y1']);
    assert.equal(todayData.days['2026-12-28'].tasks.length, 3);
    const m1 = todayData.days['2026-12-28'].tasks.find((t) => t.title === '遗留无备注');
    const m2 = todayData.days['2026-12-28'].tasks.find((t) => t.title === '遗留有备注');
    assert.equal(m1.note, '自昨日顺延');
    assert.equal(m1.isFocus, true);
    assert.equal(m1.priority, 'high');
    assert.equal(m2.note, '记得联系（自昨日顺延）');

    // Empty day rollover is safe
    assert.equal(rolloverIncompleteTasks(todayData, '2026-12-26', '2026-12-28'), 0);
  });

  it('persists memos and today reflection round-trip including special characters', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-s3-'));
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc._exited = false;
    proc.once('exit', () => { proc._exited = true; });
    await waitForHealth(TEST_PORT);
    const base = `http://127.0.0.1:${TEST_PORT}`;

    const memoText = '测试 <script>alert(1)</script> & 备忘';
    const r1 = await fetch(`${base}/api/section/memos`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: 'm1', text: memoText, pinned: true, archived: false }]),
    });
    assert.equal(r1.status, 200);

    const r2 = await fetch(`${base}/api/section/today`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        days: { '2026-12-28': { tasks: [{ id: 't1', title: '核对', done: false, isFocus: true }], reflection: '今天专注度高\n明天继续保持' } },
      }),
    });
    assert.equal(r2.status, 200);

    const loaded = await (await fetch(`${base}/api/data`)).json();
    assert.equal(loaded.memos[0].text, memoText);
    assert.equal(loaded.today.days['2026-12-28'].reflection, '今天专注度高\n明天继续保持');
  });
});
