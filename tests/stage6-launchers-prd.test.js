'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');

function walkFiles(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

describe('Stage 6: Windows Launchers & PRD Alignment', () => {
  it('batch launchers are UTF-8 without BOM, CRLF, with chcp 65001 and clean startup command', () => {
    for (const name of ['启动MyLife.bat', '创建桌面快捷方式.bat']) {
      const fp = path.join(ROOT, name);
      assert.ok(fs.existsSync(fp), `${name} must exist`);
      const buf = fs.readFileSync(fp);
      assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), `${name} must not have UTF-8 BOM`);
      const text = buf.toString('utf8');
      assert.ok(text.includes('\r\n'), `${name} must use CRLF`);
      const withoutCrlf = text.replace(/\r\n/g, '');
      assert.ok(!withoutCrlf.includes('\n'), `${name} must not have bare LF`);
      assert.ok(text.includes('chcp 65001 >nul'), `${name} must set UTF-8 code page`);
    }

    const startBat = fs.readFileSync(path.join(ROOT, '启动MyLife.bat'), 'utf8');
    assert.ok(startBat.includes('node server.js --open'), '启动MyLife.bat must call node server.js --open');
  });

  it('removed modules do not exist and have zero dangling references in active source files', () => {
    for (const removed of ['media.js', 'dev.js', 'consulting.js']) {
      assert.ok(!fs.existsSync(path.join(PUBLIC, 'js', 'modules', removed)), `${removed} must not exist`);
    }

    const activeFiles = [
      path.join(ROOT, 'server.js'),
      ...walkFiles(PUBLIC, ['.html', '.css', '.js']),
    ];

    for (const file of activeFiles) {
      const src = fs.readFileSync(file, 'utf8');
      assert.ok(!/自媒体|开发工作|咨询工作|mediaPlatforms|mediaFormats|kanban-board|dev-layout|consulting-project-card/.test(src), `Dangling removed-module reference in ${file}`);
      assert.ok(!/['"`](?:media|dev|consulting)['"`]/.test(src), `Dangling removed section key in ${file}`);
    }
  });

  it('PRD.md exists and contains all 10 required numbered sections', () => {
    const prdPath = path.join(ROOT, 'PRD.md');
    assert.ok(fs.existsSync(prdPath), 'PRD.md must exist');
    const prd = fs.readFileSync(prdPath, 'utf8');
    for (let i = 1; i <= 10; i++) {
      assert.match(prd, new RegExp(`^## ${i}\\.\\s+`, 'm'), `PRD.md missing section ## ${i}.`);
    }
  });
});
