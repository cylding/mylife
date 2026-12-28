'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const FITNESS_JS = path.join(ROOT, 'public', 'js', 'modules', 'fitness.js');

describe('Issue 1: Fitness Monthly Training Calendar', () => {
  it('computes leap year and normal month lengths and Monday-first offsets', async () => {
    const { buildFitnessCalendarMonth } = await import(pathToFileURL(FITNESS_JS).href);

    // 2024-02 is leap year, Feb 1 2024 is Thursday (offset 3 in Mon-first grid)
    const leap = buildFitnessCalendarMonth({}, '2024-02', '2024-02-15');
    assert.equal(leap.days.length, 29);
    assert.equal(leap.firstWeekdayOffset, 3);
    assert.equal(leap.days[0].dateStr, '2024-02-01');
    assert.equal(leap.days[28].dateStr, '2024-02-29');

    // 2026-12: Dec 1 2026 is Tuesday (offset 1)
    const dec = buildFitnessCalendarMonth({}, '2026-12', '2026-12-29');
    assert.equal(dec.days.length, 31);
    assert.equal(dec.firstWeekdayOffset, 1);
  });

  it('distinguishes checked, missed, upcoming, and rest days accurately', async () => {
    const { buildFitnessCalendarMonth } = await import(pathToFileURL(FITNESS_JS).href);
    const fitnessData = {
      weeklyPlan: {
        '0': { label: '休息恢复', type: 'rest' },
        '1': { label: '上肢力量', type: 'strength' },
        '2': { label: '有氧慢跑', type: 'cardio' },
        '3': { label: '下肢力量', type: 'strength' },
        '4': { label: '拉伸休息', type: 'rest' },
        '5': { label: '推拉综合', type: 'strength' },
        '6': { label: '户外跑', type: 'cardio' },
      },
      logs: [
        { id: 'l1', date: '2026-12-28', title: '胸背训练', durationMin: 50 }, // Monday (training day)
        { id: 'l2', date: '2026-12-27', title: '临时慢跑', durationMin: 30 }, // Sunday (rest day, still checked!)
      ],
    };

    const cal = buildFitnessCalendarMonth(fitnessData, '2026-12', '2026-12-29');
    const byDate = Object.fromEntries(cal.days.map((d) => [d.dateStr, d]));

    assert.equal(byDate['2026-12-28'].status, 'checked');
    assert.equal(byDate['2026-12-27'].status, 'checked');
    assert.equal(byDate['2026-12-29'].status, 'missed'); // Tuesday today, no log yet
    assert.equal(byDate['2026-12-26'].status, 'missed'); // Saturday past, no log
    assert.equal(byDate['2026-12-24'].status, 'rest');   // Thursday rest day
    assert.equal(byDate['2026-12-30'].status, 'upcoming'); // Wednesday future training day
    assert.equal(byDate['2026-12-31'].status, 'rest');   // Thursday future rest day

    const total = cal.stats.checkedDays + cal.stats.missedDays + cal.stats.restDays + cal.stats.upcomingDays;
    assert.equal(total, 31);
    assert.equal(cal.stats.checkedDays, 2);
    assert.equal(cal.stats.upcomingDays, 1);
  });

  it('wires #fit-calendar-btn in the fitness top-right actions', () => {
    const src = fs.readFileSync(FITNESS_JS, 'utf8');
    assert.ok(src.includes('id="fit-calendar-btn"'), 'missing calendar button in top-right actions');
    assert.ok(src.includes('openFitnessCalendarModal'), 'missing calendar modal handler');
  });
});
