'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const FINANCE_JS = path.join(ROOT, 'public', 'js', 'modules', 'finance.js');

describe('Issue 5: Ledger Collapse (>10 items) & Date Lookup', () => {
  it('paginateLedgerGroups collapses >10 items accurately while preserving exact full-day sums', async () => {
    const { paginateLedgerGroups, LEDGER_COLLAPSE_LIMIT } = await import(pathToFileURL(FINANCE_JS).href);
    assert.equal(LEDGER_COLLAPSE_LIMIT, 10);

    // 10 items: no truncation
    const ten = Array.from({ length: 10 }, (_, i) => ({
      id: `e${i}`,
      date: '2026-12-28',
      amount: 10,
      createdAt: `2026-12-28T0${i}:00:00Z`,
    }));
    const p10 = paginateLedgerGroups(ten, { limit: 10, expanded: false });
    assert.equal(p10.isTruncated, false);
    assert.equal(p10.hiddenCount, 0);
    assert.equal(p10.displayedCount, 10);

    // 15 items on a single day: collapsed to 10, daySum MUST still be 150 (all 15 items)
    const fifteenSameDay = Array.from({ length: 15 }, (_, i) => ({
      id: `s${i}`,
      date: '2026-12-28',
      amount: 10,
      createdAt: `2026-12-28T${String(i).padStart(2, '0')}:00:00Z`,
    }));
    const p15 = paginateLedgerGroups(fifteenSameDay, { limit: 10, expanded: false });
    assert.equal(p15.isTruncated, true);
    assert.equal(p15.hiddenCount, 5);
    assert.equal(p15.totalCount, 15);
    assert.equal(p15.displayedCount, 10);
    assert.equal(p15.groups.length, 1);
    assert.equal(p15.groups[0].items.length, 10);
    assert.equal(p15.groups[0].totalDayCount, 15);
    assert.equal(p15.groups[0].daySum, 150);
    assert.equal(p15.groups[0].isDayPartiallyTruncated, true);

    // Expanded returns all 15
    const p15Exp = paginateLedgerGroups(fifteenSameDay, { limit: 10, expanded: true });
    assert.equal(p15Exp.isTruncated, false);
    assert.equal(p15Exp.displayedCount, 15);
    assert.equal(p15Exp.groups[0].items.length, 15);
    assert.equal(p15Exp.groups[0].isDayPartiallyTruncated, false);

    // 15 items across 3 days (5 each): collapsed shows 2 full days (10 items)
    const multiDay = [];
    for (const d of ['2026-12-29', '2026-12-28', '2026-12-27']) {
      for (let i = 0; i < 5; i++) {
        multiDay.push({ id: `${d}_${i}`, date: d, amount: 5, createdAt: `${d}T0${i}:00:00Z` });
      }
    }
    const pMulti = paginateLedgerGroups(multiDay, { limit: 10, expanded: false });
    assert.equal(pMulti.isTruncated, true);
    assert.equal(pMulti.hiddenCount, 5);
    assert.deepEqual(pMulti.groups.map((g) => g.dateStr), ['2026-12-29', '2026-12-28']);
    assert.equal(pMulti.groups[0].isDayPartiallyTruncated, false);
    assert.equal(pMulti.groups[1].isDayPartiallyTruncated, false);
  });

  it('filterExpenses supports exact cross-month date lookup combined with category & keyword', async () => {
    const { filterExpenses } = await import(pathToFileURL(FINANCE_JS).href);
    const items = [
      { id: '1', date: '2026-12-28', category: '餐饮', paymentMethod: '微信支付', note: '午饭轻食' },
      { id: '2', date: '2026-12-28', category: '交通', paymentMethod: '支付宝', note: '地铁' },
      { id: '3', date: '2026-11-15', category: '餐饮', paymentMethod: '微信支付', note: '火锅聚餐' },
    ];

    // Cross-month exact date lookup ignores selectedMonth
    const nov = filterExpenses(items, { selectedMonth: '2026-12', filterDate: '2026-11-15' });
    assert.deepEqual(nov.map((x) => x.id), ['3']);

    // Date + category + keyword combined
    const exact = filterExpenses(items, { selectedMonth: '2026-12', filterDate: '2026-12-28', filterCategory: '餐饮', searchText: '轻食' });
    assert.deepEqual(exact.map((x) => x.id), ['1']);

    // Clearing filterDate restores month scope
    const dec = filterExpenses(items, { selectedMonth: '2026-12', filterDate: '', filterCategory: 'all', searchText: '' });
    assert.deepEqual(dec.map((x) => x.id), ['1', '2']);
  });

  it('wires #fin-date-filter and #fin-toggle-expand-btn in finance.js', () => {
    const src = fs.readFileSync(FINANCE_JS, 'utf8');
    assert.ok(src.includes('id="fin-date-filter"'));
    assert.ok(src.includes('id="fin-toggle-expand-btn"'));
  });
});
