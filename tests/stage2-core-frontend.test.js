'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const JS_DIR = path.join(PUBLIC, 'js');

function walkJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

describe('Stage 2: Core Frontend Infrastructure & Shell', () => {
  it('utils.js handles local dates, rollovers, escaping, money, bytes, clamp, and debounce', async () => {
    const utils = await import(pathToFileURL(path.join(JS_DIR, 'utils.js')).href);

    const now = new Date();
    const expectedToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    assert.equal(utils.getTodayStr(), expectedToday);
    assert.equal(utils.formatLocalDate(new Date(2026, 0, 5)), '2026-01-05');

    // Leap year & year rollover
    assert.equal(utils.shiftDateStr('2024-02-28', 1), '2024-02-29');
    assert.equal(utils.shiftDateStr('2026-12-31', 1), '2027-01-01');
    assert.equal(utils.shiftDateStr('2026-01-01', -1), '2025-12-31');

    // Month shifting
    assert.equal(utils.shiftMonthStr('2026-12', 1), '2027-01');
    assert.equal(utils.shiftMonthStr('2026-01', -1), '2025-12');

    // Week ranges (Monday and Sunday)
    assert.deepEqual(utils.getWeekDateRange('2026-12-28'), { start: '2026-12-28', end: '2027-01-03' }); // Mon
    assert.deepEqual(utils.getWeekDateRange('2027-01-03'), { start: '2026-12-28', end: '2027-01-03' }); // Sun

    // Past month elapsed days
    assert.equal(utils.getDaysElapsedInMonth('2024-02'), 29);
    assert.equal(utils.getDaysElapsedInMonth('2026-11'), 30);

    // XSS escaping
    assert.equal(
      utils.escapeHtml(`<script>"'&`),
      '&lt;script&gt;&quot;&#39;&amp;',
    );

    // Formatting
    assert.equal(utils.formatMoney(1234.5), '¥1,234.50');
    assert.equal(utils.formatMoneyCompact(100), '¥100');
    assert.equal(utils.formatMoneyCompact(12.5), '¥12.50');
    assert.equal(utils.formatBytes(512), '512 B');
    assert.equal(utils.formatBytes(2048), '2.0 KB');
    assert.equal(utils.clamp(150, 0, 100), 100);
    assert.equal(utils.clamp(-5, 0, 100), 0);

    // Debounce coalesces rapid calls
    let calls = 0;
    let lastVal = null;
    const fn = utils.debounce((v) => {
      calls += 1;
      lastVal = v;
    }, 40);
    fn('a');
    fn('b');
    fn('c');
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(calls, 1);
    assert.equal(lastVal, 'c');
  });

  it('icons.js exposes all active module/UI icons and omits removed module icons', async () => {
    const { icon } = await import(pathToFileURL(path.join(JS_DIR, 'icons.js')).href);
    const active = ['overview', 'today', 'fitness', 'diet', 'finance', 'settings', 'plus', 'check', 'trash', 'edit', 'pin', 'star', 'sun', 'moon', 'water', 'download', 'upload', 'refresh', 'alert', 'arrowRight'];
    for (const name of active) {
      const svg = icon(name, 16);
      assert.match(svg, /^<svg .*width="16".*>.*<.*<\/svg>$/, `icon ${name} must have non-empty svg path`);
    }
    for (const removed of ['media', 'dev', 'consulting']) {
      const svg = icon(removed, 16);
      assert.match(svg, /><\/svg>$/, `removed icon ${removed} must not have svg paths`);
    }
  });

  it('store.js manages load, save, disconnect error detection, reconnect, and replaceAllData', async () => {
    const origFetch = globalThis.fetch;
    const origDocument = globalThis.document;
    globalThis.document = { documentElement: { dataset: {} } };

    const store = await import(pathToFileURL(path.join(JS_DIR, 'store.js')).href);
    try {
      const events = [];
      const unsub = store.subscribe((e) => events.push(e));

      globalThis.fetch = async (url) => {
        if (url === '/api/data') {
          return {
            ok: true,
            json: async () => ({
              meta: { updatedAt: '2026-12-28T00:00:00.000Z' },
              memos: [],
              settings: { theme: 'dark' },
            }),
          };
        }
        if (url === '/api/section/memos') {
          return { ok: true, json: async () => ({ ok: true, updatedAt: '2026-12-28T01:00:00.000Z' }) };
        }
        throw new Error('unexpected url');
      };

      await store.loadInitialData();
      assert.equal(globalThis.document.documentElement.dataset.theme, 'dark');
      assert.equal(store.getSaveMeta().saveStatus, 'saved');
      assert.equal(store.getSaveMeta().connectionLost, false);

      const okRes = await store.saveSection('memos', (list) => {
        list.push({ id: 'm1', text: '测试' });
        return list;
      });
      assert.equal(okRes.ok, true);
      assert.equal(store.getState().memos.length, 1);
      assert.equal(store.getSaveMeta().lastSavedAt, '2026-12-28T01:00:00.000Z');

      // Simulate backend disconnect
      globalThis.fetch = async () => {
        throw new Error('ECONNREFUSED');
      };
      const failRes = await store.saveSection('memos', (list) => list);
      assert.equal(failRes.ok, false);
      assert.equal(store.getSaveMeta().saveStatus, 'error');
      assert.equal(store.getSaveMeta().connectionLost, true);

      // Reconnect succeeds
      globalThis.fetch = async (url) => {
        assert.equal(url, '/api/health');
        return { ok: true };
      };
      const reconnected = await store.checkConnection();
      assert.equal(reconnected, true);
      assert.equal(store.getSaveMeta().connectionLost, false);
      assert.equal(store.getSaveMeta().saveStatus, 'saved');

      // replaceAllData applies theme & state
      store.replaceAllData({ meta: { updatedAt: '2026-12-28T02:00:00.000Z' }, memos: [], settings: { theme: 'light' } });
      assert.equal(globalThis.document.documentElement.dataset.theme, 'light');
      assert.equal(store.getState().memos.length, 0);
      assert.ok(events.length >= 4);

      unsub();
    } finally {
      globalThis.fetch = origFetch;
      if (origDocument === undefined) delete globalThis.document;
      else globalThis.document = origDocument;
    }
  });

  it('passes syntax check, offline HTML check, and ES module import/export integrity', () => {
    const jsFiles = [path.join(ROOT, 'server.js'), ...walkJs(JS_DIR)];
    assert.equal(jsFiles.length, 11, 'expected 11 JS files (server.js + 10 frontend files)');
    for (const file of jsFiles) {
      execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    }

    const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
    const htmlNoSvgNs = html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
    assert.ok(!/https?:\/\//i.test(htmlNoSvgNs), 'index.html must not contain external HTTP/CDN links');

    const frontendFiles = jsFiles.filter((f) => f !== path.join(ROOT, 'server.js'));
    const exportsMap = new Map();
    for (const file of frontendFiles) {
      const src = fs.readFileSync(file, 'utf8');
      const exported = new Set();
      for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/g)) {
        exported.add(m[1]);
      }
      for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
        for (const part of m[1].split(',')) {
          const cleaned = part.trim().split(/\s+as\s+/).pop().trim();
          if (cleaned) exported.add(cleaned);
        }
      }
      exportsMap.set(path.resolve(file), exported);
    }

    for (const file of frontendFiles) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
        const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
        const target = path.resolve(path.dirname(file), m[2]);
        assert.ok(fs.existsSync(target), `Missing import target ${m[2]} in ${file}`);
        const avail = exportsMap.get(target);
        for (const name of names) {
          assert.ok(avail && avail.has(name), `Missing export '${name}' in ${target} imported by ${file}`);
        }
      }
    }
  });
});
