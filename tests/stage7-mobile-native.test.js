'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const STORE_JS = path.join(ROOT, 'public', 'js', 'store.js');
const CSS_FILE = path.join(ROOT, 'public', 'styles', 'app.css');
const HTML_FILE = path.join(ROOT, 'public', 'index.html');

function createMockCapacitor() {
  const files = new Map();
  let lastShare = null;

  const fullKey = (directory, p) => `${directory}:${String(p).replace(/^\/+/, '')}`;

  const Filesystem = {
    async mkdir() {
      return {};
    },
    async readFile({ path: p, directory }) {
      const k = fullKey(directory, p);
      if (!files.has(k)) throw new Error('ENOENT');
      return { data: files.get(k) };
    },
    async writeFile({ path: p, directory, data }) {
      files.set(fullKey(directory, p), String(data));
      return { uri: `file:///mock/${directory}/${p}` };
    },
    async deleteFile({ path: p, directory }) {
      files.delete(fullKey(directory, p));
      return {};
    },
    async readdir({ path: p, directory }) {
      const prefix = `${fullKey(directory, p)}/`;
      const out = [];
      for (const [k, val] of files.entries()) {
        if (k.startsWith(prefix)) {
          const rest = k.slice(prefix.length);
          if (!rest.includes('/')) {
            out.push({ name: rest, type: 'file', size: Buffer.byteLength(val, 'utf8'), mtime: Date.now() });
          }
        }
      }
      return { files: out };
    },
    async getUri({ path: p, directory }) {
      return { uri: `file:///mock/${directory}/${p}` };
    },
  };

  const Share = {
    async share(opts) {
      lastShare = opts;
      return { activityType: 'mock' };
    },
  };

  return {
    files,
    getLastShare: () => lastShare,
    capacitor: {
      isNativePlatform: () => true,
      Plugins: { Filesystem, Share },
    },
  };
}

describe('Stage 7: Mobile Responsive & Capacitor Native Storage', () => {
  it('store.js handles native init, save, auto-backup pruning, export, import, reset, and restore safely', async () => {
    const origCap = globalThis.Capacitor;
    const origDoc = globalThis.document;
    const origFetch = globalThis.fetch;

    const metaAttrs = {};
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector(sel) {
        if (sel === 'meta[name="theme-color"]') {
          return { setAttribute: (k, v) => { metaAttrs[k] = v; } };
        }
        return null;
      },
    };
    globalThis.fetch = async () => {
      throw new Error('native mode must not call fetch');
    };

    const mock = createMockCapacitor();
    // Seed 32 old auto backups to verify pruning keeps latest 30
    for (let i = 1; i <= 32; i++) {
      const mm = i <= 28 ? '01' : '02';
      const dd = String(i <= 28 ? i : i - 28).padStart(2, '0');
      mock.files.set(`DATA:mylife/backups/auto-2025-${mm}-${dd}.json`, '{}');
    }
    globalThis.Capacitor = mock.capacitor;

    try {
      const store = await import(`${pathToFileURL(STORE_JS).href}?nativeTest=${Date.now()}`);
      assert.equal(store.isNativeApp(), true);

      const initial = await store.loadInitialData();
      assert.ok(Array.isArray(initial.memos));
      assert.equal(metaAttrs.content, '#f1f5f3');

      await store.saveSection('memos', (list) => {
        list.push({ id: 'm1', text: '安卓离线备忘', pinned: true, archived: false });
        return list;
      });
      await store.saveSection('settings', (s) => {
        s.theme = 'dark';
        return s;
      });
      assert.equal(globalThis.document.documentElement.dataset.theme, 'dark');
      assert.equal(metaAttrs.content, '#09131c');

      const meta = await store.getStorageMeta();
      assert.equal(meta.isNative, true);
      assert.ok(meta.dataFilePath.includes('Android'));
      const autos = meta.backups.filter((b) => /^auto-\d{4}-\d{2}-\d{2}\.json$/.test(b.filename));
      assert.equal(autos.length, 30, 'auto backups should be pruned to 30');

      const exp = await store.exportBackupData();
      assert.equal(exp.ok, true);
      assert.equal(exp.shared, true);
      assert.ok(mock.getLastShare().url.includes('mylife-backup-'));

      // Reject malformed import
      await assert.rejects(() => store.importBackupData({ foo: 1 }));

      // Reset demo then empty (saves pre-reset safety backups)
      const demo = await store.resetAllData('demo');
      assert.equal(demo.ok, true);
      assert.ok(demo.safetyBackup.startsWith('pre-reset-'));
      assert.ok(demo.data.finance.expenses.length > 0);

      const empty = await store.resetAllData('empty');
      assert.equal(empty.data.memos.length, 0);

      // Path traversal blocked on native restore
      await assert.rejects(() => store.restoreBackupSnapshot('../mylife-data.json'));

      // Restore back to pre-reset snapshot
      const restored = await store.restoreBackupSnapshot(demo.safetyBackup);
      assert.equal(restored.data.memos[0].text, '安卓离线备忘');
    } finally {
      if (origCap === undefined) delete globalThis.Capacitor;
      else globalThis.Capacitor = origCap;
      if (origDoc === undefined) delete globalThis.document;
      else globalThis.document = origDoc;
      globalThis.fetch = origFetch;
    }
  });

  it('includes open-source configs, CI Android workflow, and mobile responsive rules', () => {
    for (const rel of [
      'package.json',
      'capacitor.config.json',
      'LICENSE',
      'README.md',
      '.gitattributes',
      '.github/workflows/ci-and-android.yml',
    ]) {
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing ${rel}`);
    }

    const cap = JSON.parse(fs.readFileSync(path.join(ROOT, 'capacitor.config.json'), 'utf8'));
    assert.equal(cap.webDir, 'public');
    assert.equal(cap.appName, 'MyLife');

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.license, 'MIT');
    assert.ok(pkg.dependencies['@capacitor/android']);
    assert.ok(pkg.dependencies['@capacitor/filesystem']);
    assert.ok(pkg.dependencies['@capacitor/share']);

    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    assert.ok(/^data\/$/m.test(gitignore), '.gitignore must ignore data/');
    assert.ok(/^node_modules\/$/m.test(gitignore), '.gitignore must ignore node_modules/');

    const html = fs.readFileSync(HTML_FILE, 'utf8');
    assert.ok(html.includes('viewport-fit=cover'));
    assert.ok(html.includes('id="mobile-theme-btn"'));

    const css = fs.readFileSync(CSS_FILE, 'utf8');
    assert.ok(css.includes('@media (max-width: 720px)'));
    assert.ok(css.includes('env(safe-area-inset-bottom)'));

    const prd = fs.readFileSync(path.join(ROOT, 'PRD.md'), 'utf8');
    assert.ok(!/d:\\mylife\.app/i.test(prd), 'PRD.md must not contain local absolute paths');

    // Custom Android moss-teal brand icon & light/dark splash resources
    const colorsXml = fs.readFileSync(path.join(ROOT, 'android/app/src/main/res/values/colors.xml'), 'utf8');
    assert.ok(colorsXml.includes('#2A7B69'));
    assert.ok(colorsXml.includes('#F1F5F3'));
    assert.ok(colorsXml.includes('#09131C'));
    assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/res/drawable/ic_splash_brand.xml')));
    assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/res/drawable/ic_launcher_foreground.xml')));
    assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/res/values-night/styles.xml')));
    assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/res/drawable-night-port-xxxhdpi/splash.png')));
    assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/res/drawable-port-xxxhdpi/splash.png')));
  });
});
