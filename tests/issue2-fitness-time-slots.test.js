'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FITNESS_JS = path.join(ROOT, 'public', 'js', 'modules', 'fitness.js');
const TEST_PORT = 3922;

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

describe('Issue 2: Fitness Morning/Noon/Evening Time Slots', () => {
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

  it('normalizeDaySlots and getFilledDaySlots handle empty, partial, and full inputs', async () => {
    const { normalizeDaySlots, getFilledDaySlots } = await import(pathToFileURL(FITNESS_JS).href);

    assert.deepEqual(normalizeDaySlots(undefined), { morning: '', noon: '', evening: '' });
    assert.deepEqual(normalizeDaySlots({ morning: '  晨跑  ', noon: '', evening: '力量' }), {
      morning: '晨跑',
      noon: '',
      evening: '力量',
    });

    assert.deepEqual(getFilledDaySlots({ label: '休息' }), []);
    const partial = getFilledDaySlots({ slots: { morning: '晨跑20分', noon: '   ', evening: '胸肩力量' } });
    assert.equal(partial.length, 2);
    assert.deepEqual(partial.map((x) => [x.short, x.text]), [['早', '晨跑20分'], ['晚', '胸肩力量']]);

    const full = getFilledDaySlots({ slots: { morning: '拉伸', noon: '快走', evening: '核心' } });
    assert.equal(full.length, 3);
  });

  it('buildFitnessCalendarMonth includes filled slots for each day', async () => {
    const { buildFitnessCalendarMonth } = await import(pathToFileURL(FITNESS_JS).href);
    const cal = buildFitnessCalendarMonth({
      weeklyPlan: {
        '1': { label: '上肢力量', type: 'strength', slots: { morning: '晨跑', evening: '卧推' } },
      },
    }, '2026-12', '2026-12-29');
    const mon = cal.days.find((d) => d.dateStr === '2026-12-28');
    assert.equal(mon.slots.length, 2);
    assert.equal(mon.slots[0].short, '早');
    assert.equal(mon.slots[1].short, '晚');
  });

  it('persists weeklyPlan slots and log timeSlot via server and stays backward-compatible', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mylife-i2-'));
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc._exited = false;
    proc.once('exit', () => { proc._exited = true; });
    await waitForHealth(TEST_PORT);
    const base = `http://127.0.0.1:${TEST_PORT}`;

    const initial = await (await fetch(`${base}/api/data`)).json();
    assert.deepEqual(initial.fitness.weeklyPlan['1'].slots, { morning: '', noon: '', evening: '' });

    const updatedFitness = {
      ...initial.fitness,
      weeklyPlan: {
        ...initial.fitness.weeklyPlan,
        '1': { label: '上肢力量', type: 'strength', note: '', slots: { morning: '晨跑20分', noon: '', evening: '力量45分' } },
        '2': { label: '有氧', type: 'cardio', note: '' }, // legacy record without slots
      },
      logs: [{
        id: 'fl_ts',
        date: '2026-12-28',
        title: '晚间力量',
        type: 'strength',
        timeSlot: 'evening',
        durationMin: 45,
        exercises: [],
      }],
    };
    const put = await fetch(`${base}/api/section/fitness`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedFitness),
    });
    assert.equal(put.status, 200);

    const saved = await (await fetch(`${base}/api/data`)).json();
    assert.equal(saved.fitness.weeklyPlan['1'].slots.morning, '晨跑20分');
    assert.equal(saved.fitness.weeklyPlan['1'].slots.evening, '力量45分');
    assert.equal(saved.fitness.logs[0].timeSlot, 'evening');
  });
});
