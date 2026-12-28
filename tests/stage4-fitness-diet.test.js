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
const TEST_PORT = 3911;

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

describe('Stage 4: Fitness & Diet', () => {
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

  it('computeFitnessSummary calculates weekly/monthly stats and weight delta accurately', async () => {
    const { computeFitnessSummary } = await import(pathToFileURL(path.join(MODULES_DIR, 'fitness.js')).href);
    const data = {
      weeklyPlan: { '1': { label: '胸肩三头', type: 'strength' } },
      logs: [
        { id: 'l1', date: '2026-12-28', durationMin: 50 }, // Mon (this week + Dec)
        { id: 'l2', date: '2026-12-15', durationMin: 40 }, // Dec
        { id: 'l3', date: '2026-11-30', durationMin: 30 }, // Nov
      ],
      weights: [
        { id: 'w1', date: '2026-12-20', weightKg: 71.5 },
        { id: 'w2', date: '2026-12-28', weightKg: 70.8 },
      ],
    };
    const s = computeFitnessSummary(data, '2026-12-28', '2026-12');
    assert.equal(s.weekCount, 1);
    assert.equal(s.monthCount, 2);
    assert.equal(s.monthMinutes, 90);
    assert.equal(s.todayPlan.label, '胸肩三头');
    assert.equal(s.latestWeight.weightKg, 70.8);
    assert.equal(s.weightDelta, -0.7);

    // Single weight entry & empty
    const single = computeFitnessSummary({ weights: [{ date: '2026-12-28', weightKg: 70.0 }] }, '2026-12-28', '2026-12');
    assert.equal(single.weightDelta, null);
    const empty = computeFitnessSummary({}, '2026-12-28', '2026-12');
    assert.equal(empty.latestWeight, null);
    assert.equal(empty.weightDelta, null);
  });

  it('renderWeightSvg handles 0, 1, 2+, and identical weights without NaN/Infinity', async () => {
    const { renderWeightSvg } = await import(pathToFileURL(path.join(MODULES_DIR, 'fitness.js')).href);
    const empty = renderWeightSvg([]);
    assert.match(empty, /至少 2 次体重/);

    const one = renderWeightSvg([{ date: '2026-12-28', weightKg: 70.2 }]);
    assert.match(one, /<svg/);
    assert.match(one, /<circle/);
    assert.ok(!/NaN|Infinity/.test(one));

    const same = renderWeightSvg([
      { date: '2026-12-20', weightKg: 70.0 },
      { date: '2026-12-28', weightKg: 70.0 },
    ]);
    assert.match(same, /<path/);
    assert.ok(!/NaN|Infinity/.test(same));
  });

  it('computeDietSummary and applyRecipeToMealDay respect optional nutrition fields', async () => {
    const { computeDietSummary, applyRecipeToMealDay } = await import(pathToFileURL(path.join(MODULES_DIR, 'diet.js')).href);

    const blank = computeDietSummary({
      waterCups: 3,
      meals: {
        breakfast: { planned: '蛋奶', checked: true, calories: null, protein: null },
        lunch: { planned: '米饭', checked: false, calories: '', protein: '' },
      },
    });
    assert.equal(blank.waterCups, 3);
    assert.equal(blank.checkedCount, 1);
    assert.equal(blank.hasKcal, false);
    assert.equal(blank.hasProtein, false);

    const partial = computeDietSummary({
      waterCups: 6,
      meals: {
        breakfast: { checked: true, calories: 410, protein: 22 },
        lunch: { checked: true, calories: 560, protein: null },
        dinner: { checked: false, calories: null, protein: 30 },
      },
    });
    assert.equal(partial.checkedCount, 2);
    assert.equal(partial.hasKcal, true);
    assert.equal(partial.totalKcal, 970);
    assert.equal(partial.hasProtein, true);
    assert.equal(partial.totalProtein, 52);

    const dietData = { days: {} };
    applyRecipeToMealDay(dietData, '2026-12-28', {
      name: '番茄牛肉汤',
      description: '番茄+瘦牛肉+嫩豆腐',
      mealType: 'dinner',
      calories: 380,
      protein: 34,
    }, 'dinner');
    assert.equal(dietData.days['2026-12-28'].meals.dinner.planned, '番茄牛肉汤（番茄+瘦牛肉+嫩豆腐）');
    assert.equal(dietData.days['2026-12-28'].meals.dinner.calories, 380);
    assert.equal(dietData.days['2026-12-28'].meals.lunch.planned, '');
  });

  it('persists mixed strength+cardio fitness logs and multi-field diet days via server', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-s4-'));
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc._exited = false;
    proc.once('exit', () => { proc._exited = true; });
    await waitForHealth(TEST_PORT);
    const base = `http://127.0.0.1:${TEST_PORT}`;

    const fitPayload = {
      weeklyPlan: { '1': { label: '综合训练', type: 'mixed', note: '' } },
      logs: [{
        id: 'fl_mix',
        date: '2026-12-28',
        title: '力量+跑步',
        type: 'mixed',
        durationMin: 60,
        feeling: 'good',
        exercises: [
          { id: 'e1', kind: 'strength', name: '卧推', sets: 4, reps: '10', weightKg: 60 },
          { id: 'e2', kind: 'cardio', name: '慢跑', durationMin: 20, distanceKm: 3.5 },
        ],
      }],
      weights: [{ id: 'w1', date: '2026-12-28', weightKg: 70.1, note: '' }],
    };
    const dietPayload = {
      days: {
        '2026-12-28': {
          waterCups: 5,
          meals: {
            breakfast: { planned: '燕麦', actual: '燕麦+牛奶', checked: true, calories: 350, protein: 16 },
            lunch: { planned: '轻食', actual: '鸡胸饭', checked: true, calories: null, protein: null },
          },
        },
      },
      recipes: [{ id: 'rc1', name: '燕麦碗', mealType: 'breakfast', description: '燕麦+牛奶+鸡蛋', calories: 350, protein: 18 }],
    };

    assert.equal((await fetch(`${base}/api/section/fitness`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fitPayload),
    })).status, 200);
    assert.equal((await fetch(`${base}/api/section/diet`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dietPayload),
    })).status, 200);

    const saved = await (await fetch(`${base}/api/data`)).json();
    assert.equal(saved.fitness.logs[0].exercises.length, 2);
    assert.equal(saved.fitness.logs[0].exercises[0].weightKg, 60);
    assert.equal(saved.fitness.logs[0].exercises[1].distanceKm, 3.5);
    assert.equal(saved.diet.days['2026-12-28'].meals.breakfast.calories, 350);
    assert.equal(saved.diet.days['2026-12-28'].meals.lunch.actual, '鸡胸饭');
  });
});
