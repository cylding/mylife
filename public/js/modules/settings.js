import { icon } from '../icons.js';
import {
  isNativeApp,
  getStorageMeta,
  exportBackupData,
  importBackupData,
  resetAllData,
  restoreBackupSnapshot,
} from '../store.js';
import { formatDateTimeLocal, formatBytes, escapeHtml } from '../utils.js';

export function buildImportPreview(parsed = {}) {
  return [
    `快速备忘：${Array.isArray(parsed.memos) ? parsed.memos.length : 0} 条`,
    `今日计划：${Object.keys(parsed.today?.days || {}).length} 天记录`,
    `健身日志：${parsed.fitness?.logs?.length || 0} 条`,
    `饮食记录：${Object.keys(parsed.diet?.days || {}).length} 天 / 食谱 ${parsed.diet?.recipes?.length || 0} 条`,
    `日常支出：${parsed.finance?.expenses?.length || 0} 笔`,
  ].join('\n');
}

export function removeTagFromList(list = [], val) {
  if (!Array.isArray(list) || list.length <= 1) {
    return { ok: false, list: Array.isArray(list) ? [...list] : [] };
  }
  return { ok: true, list: list.filter((x) => x !== val) };
}

export function renderSettings(root, ctx) {
  const settings = ctx.getState().settings || {};
  const expenseCategories = settings.expenseCategories || [];
  const paymentMethods = settings.paymentMethods || [];

  root.innerHTML = `
    <div class="section-grid-2" style="align-items:start;">
      <section class="card stack">
        <h2 class="card-title">${isNativeApp() ? 'Android 本地离线私有存储' : '本地存储状态'}</h2>
        <div id="storage-meta-box" class="stack-sm">
          <div class="small muted">${isNativeApp() ? '正在读取设备本地存储信息…' : '正在读取本地硬盘信息…'}</div>
        </div>
        <div class="row-wrap" style="padding-top:6px;">
          <button type="button" class="btn btn-primary btn-sm" id="export-backup-btn">${icon('download', 14)} 导出完整备份 (.json)</button>
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            ${icon('upload', 14)} 从备份文件恢复
            <input type="file" id="import-file-input" accept=".json,application/json" class="hidden" />
          </label>
        </div>
      </section>

      <section class="card stack">
        <h2 class="card-title">基础偏好与目标</h2>
        <form id="pref-form" class="stack">
          <div class="field">
            <label class="field-label">界面主题</label>
            <div class="row">
              <button type="button" class="pill ${settings.theme !== 'dark' ? 'active' : ''}" data-set-theme="light">${icon('sun', 13)} 浅色暖纸</button>
              <button type="button" class="pill ${settings.theme === 'dark' ? 'active' : ''}" data-set-theme="dark">${icon('moon', 13)} 深色夜间</button>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label class="field-label">每日饮水目标（杯）</label>
              <input type="number" name="dailyWaterGoal" class="input" min="1" max="24" value="${settings.dailyWaterGoal || 8}" />
            </div>
            <div class="field">
              <label class="field-label">月度支出预算（元，0 表示不限）</label>
              <input type="number" name="monthlyExpenseBudget" class="input" min="0" step="100" value="${settings.monthlyExpenseBudget ?? 3000}" />
            </div>
          </div>
          <div>
            <button type="submit" class="btn btn-primary btn-sm">保存偏好设置</button>
          </div>
        </form>
      </section>
    </div>

    <section class="card stack">
      <h2 class="card-title">自定义常用分类与支付方式</h2>
      <div class="section-grid-2">
        ${renderTagEditor('expenseCategories', '财务支出分类', expenseCategories)}
        ${renderTagEditor('paymentMethods', '常用支付方式', paymentMethods)}
      </div>
    </section>

    <section class="card stack">
      <div class="row-between">
        <div>
          <h2 class="card-title">本地自动备份快照</h2>
          <div class="card-subtitle">每天首次保存自动生成一份快照，最多保留最近 30 份</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="refresh-meta-btn">${icon('refresh', 13)} 刷新列表</button>
      </div>
      <div id="backups-list-box" class="small muted">加载中…</div>
    </section>

    <section class="card stack">
      <h2 class="card-title">示例数据与重置</h2>
      <div class="small muted">在执行重置前，系统都会自动把当前数据保存为一份「重置前快照」，方便随时恢复。</div>
      <div class="row-wrap">
        <button type="button" class="btn btn-secondary btn-sm" id="load-demo-btn">填入体验演示数据</button>
        <button type="button" class="btn btn-danger-soft btn-sm" id="reset-empty-btn">清空全部数据</button>
      </div>
    </section>
  `;

  loadMeta(root, ctx);

  root.querySelector('#refresh-meta-btn').addEventListener('click', () => loadMeta(root, ctx));
  root.querySelector('#export-backup-btn').addEventListener('click', async () => {
    try {
      const res = await exportBackupData();
      ctx.showToast(res?.shared ? '已调起系统分享/保存备份' : '已开始导出备份文件', 'success');
    } catch (err) {
      ctx.showToast(err.message || '导出失败', 'error');
    }
  });

  // Theme toggle pills
  root.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.setTheme;
      ctx.saveSection('settings', (s) => {
        s.theme = theme;
        return s;
      });
    });
  });

  // Save numeric preferences
  root.querySelector('#pref-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    ctx.saveSection('settings', (s) => {
      s.dailyWaterGoal = Math.max(1, Number(fd.get('dailyWaterGoal')) || 8);
      s.monthlyExpenseBudget = Math.max(0, Number(fd.get('monthlyExpenseBudget')) || 0);
      return s;
    });
    ctx.showToast('偏好设置已保存', 'success');
  });

  // Tag editors
  root.querySelectorAll('[data-add-tag-key]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const key = form.dataset.addTagKey;
      const val = form.tagValue.value.trim();
      if (!val) return;
      ctx.saveSection('settings', (s) => {
        const list = Array.isArray(s[key]) ? s[key] : [];
        if (!list.includes(val)) list.push(val);
        s[key] = list;
        return s;
      });
    });
  });

  root.querySelectorAll('[data-del-tag-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.delTagKey;
      const val = btn.dataset.delTagVal;
      const curList = ctx.getState().settings?.[key] || [];
      const res = removeTagFromList(curList, val);
      if (!res.ok) {
        ctx.showToast('至少需要保留 1 个选项', 'warning');
        return;
      }
      ctx.saveSection('settings', (s) => {
        s[key] = res.list;
        return s;
      });
    });
  });

  // Import JSON backup
  root.querySelector('#import-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let parsed;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch (_) {
      ctx.showToast('读取备份文件失败，请确认是有效的 JSON 文件', 'error');
      return;
    }

    const preview = buildImportPreview(parsed);

    const ok = await ctx.confirmDialog({
      title: '确认从备份恢复？',
      message: `即将用「${file.name}」覆盖当前数据（恢复前会自动生成安全快照）：\n\n${preview}`,
      confirmText: '确认恢复',
      danger: false,
    });
    if (!ok) return;

    try {
      await importBackupData(parsed);
      ctx.showToast('备份已成功恢复', 'success');
      ctx.rerender();
    } catch (err) {
      ctx.showToast(err.message, 'error');
    }
  });

  // Load demo data
  root.querySelector('#load-demo-btn').addEventListener('click', async () => {
    const ok = await ctx.confirmDialog({
      title: '填入演示数据',
      message: '将用一套包含 6 个模块示例记录的数据替换当前内容（当前数据会先自动备份）。确定继续吗？',
      confirmText: '确认填入',
    });
    if (!ok) return;
    try {
      await resetAllData('demo');
      ctx.showToast('已填入演示数据，欢迎体验！', 'success');
      ctx.rerender();
    } catch (err) {
      ctx.showToast(err.message, 'error');
    }
  });

  // Reset empty
  root.querySelector('#reset-empty-btn').addEventListener('click', async () => {
    const ok = await ctx.confirmDialog({
      title: '清空全部数据',
      message: '确定清空所有模块的数据并恢复为空白初始状态吗？系统会先自动保存一份「重置前快照」在 backups 目录中。',
      confirmText: '确认清空',
      danger: true,
    });
    if (!ok) return;
    try {
      await resetAllData('empty');
      ctx.showToast('已清空并保存重置前快照', 'info');
      ctx.rerender();
    } catch (err) {
      ctx.showToast(err.message, 'error');
    }
  });
}

function renderTagEditor(key, title, list) {
  return `
    <div class="card-subtle stack-sm">
      <div class="field-label">${title}</div>
      <div class="tag-chip-list">
        ${list.map((tag) => `
          <span class="tag-chip">
            ${escapeHtml(tag)}
            <button type="button" data-del-tag-key="${key}" data-del-tag-val="${escapeHtml(tag)}" title="移除">×</button>
          </span>
        `).join('')}
      </div>
      <form class="row" data-add-tag-key="${key}" style="margin-top:4px;">
        <input type="text" name="tagValue" class="input input-sm" placeholder="添加新标签…" />
        <button type="submit" class="btn btn-secondary btn-sm">添加</button>
      </form>
    </div>
  `;
}

async function loadMeta(root, ctx) {
  const metaBox = root.querySelector('#storage-meta-box');
  const backupBox = root.querySelector('#backups-list-box');
  try {
    const meta = await getStorageMeta();

    if (metaBox) {
      metaBox.innerHTML = `
        <div><span class="small muted">主数据文件路径：</span><div class="mono-path" style="margin-top:3px;">${escapeHtml(meta.dataFilePath)}</div></div>
        <div><span class="small muted">自动备份目录：</span><div class="mono-path" style="margin-top:3px;">${escapeHtml(meta.backupsDirPath)}</div></div>
        <div class="row-wrap small" style="gap:14px;margin-top:4px;">
          <span>文件大小：<strong class="tabular">${formatBytes(meta.fileSizeBytes)}</strong></span>
          <span>最近存盘：<strong class="tabular">${formatDateTimeLocal(meta.updatedAt)}</strong></span>
        </div>
      `;
    }

    if (backupBox) {
      const backups = meta.backups || [];
      if (backups.length === 0) {
        backupBox.innerHTML = '<div class="empty-state">暂未生成备份快照。</div>';
        return;
      }
      backupBox.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>快照文件名</th>
              <th>类型</th>
              <th>大小</th>
              <th>生成时间</th>
              <th style="text-align:right;">操作</th>
            </tr>
          </thead>
          <tbody>
            ${backups.map((b) => `
              <tr>
                <td class="mono-path" style="display:inline-block;padding:2px 7px;margin:2px 0;">${escapeHtml(b.filename)}</td>
                <td><span class="badge">${escapeHtml(b.kind)}</span></td>
                <td class="tabular muted">${formatBytes(b.sizeBytes)}</td>
                <td class="tabular muted">${formatDateTimeLocal(b.mtime)}</td>
                <td style="text-align:right;">
                  <button type="button" class="btn btn-secondary btn-xs" data-restore-backup="${escapeHtml(b.filename)}">恢复此版本</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
      backupBox.querySelectorAll('[data-restore-backup]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const filename = btn.dataset.restoreBackup;
          const ok = await ctx.confirmDialog({
            title: '恢复本地快照',
            message: `确定恢复到快照「${filename}」吗？当前最新数据会自动另存为恢复前快照。`,
            confirmText: '确认恢复',
          });
          if (!ok) return;
          try {
            await restoreBackupSnapshot(filename);
            ctx.showToast('已成功恢复到选定快照', 'success');
            ctx.rerender();
          } catch (err) {
            ctx.showToast(err.message, 'error');
          }
        });
      });
    }
  } catch (err) {
    if (metaBox) metaBox.innerHTML = `<div class="small" style="color:var(--danger);">读取失败：${escapeHtml(err.message)}</div>`;
  }
}
