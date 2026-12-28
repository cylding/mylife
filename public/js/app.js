import { icon } from './icons.js';
import {
  getTodayStr,
  getCurrentMonthStr,
  formatChineseDate,
  formatTimeShort,
  formatMoneyCompact,
  escapeHtml,
} from './utils.js';
import {
  loadInitialData,
  getState,
  getSaveMeta,
  saveSection,
  subscribe,
  checkConnection,
} from './store.js';

import { renderOverview } from './modules/overview.js';
import { renderToday } from './modules/today.js';
import { renderFitness } from './modules/fitness.js';
import { renderDiet } from './modules/diet.js';
import { renderFinance } from './modules/finance.js';
import { renderSettings } from './modules/settings.js';

const MODULES = [
  {
    id: 'overview',
    label: '首页总览',
    icon: 'overview',
    accent: 'var(--accent-overview)',
    subtitle: () => formatChineseDate(getTodayStr()),
    badge: () => '',
    render: renderOverview,
  },
  {
    id: 'today',
    label: '今日计划',
    icon: 'today',
    accent: 'var(--accent-today)',
    subtitle: () => `聚焦今天 · ${formatChineseDate(getTodayStr())}`,
    badge: (s) => {
      const tasks = s?.today?.days?.[getTodayStr()]?.tasks || [];
      const undone = tasks.filter((t) => !t.done).length;
      return undone > 0 ? String(undone) : '';
    },
    render: renderToday,
  },
  {
    id: 'fitness',
    label: '健身计划',
    icon: 'fitness',
    accent: 'var(--accent-fitness)',
    subtitle: () => '每周训练分化 · 力量与有氧日志 · 体重趋势',
    badge: () => '',
    render: renderFitness,
  },
  {
    id: 'diet',
    label: '饮食计划',
    icon: 'diet',
    accent: 'var(--accent-diet)',
    subtitle: () => '轻量三餐规划 · 喝水打卡 · 常吃食谱',
    badge: (s) => {
      const todayDiet = s?.diet?.days?.[getTodayStr()];
      if (!todayDiet) return '';
      const goal = s?.settings?.dailyWaterGoal || 8;
      return `${todayDiet.waterCups || 0}/${goal}`;
    },
    render: renderDiet,
  },
  {
    id: 'finance',
    label: '财务记录',
    icon: 'finance',
    accent: 'var(--accent-finance)',
    subtitle: () => '只记每日支出 · 分类占比 · 月度预算进度',
    badge: (s) => {
      const today = getTodayStr();
      const sum = (s?.finance?.expenses || [])
        .filter((e) => e.date === today)
        .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
      return sum > 0 ? formatMoneyCompact(sum) : '';
    },
    render: renderFinance,
  },
  {
    id: 'settings',
    label: '数据与设置',
    icon: 'settings',
    accent: 'var(--accent-settings)',
    subtitle: () => '本地硬盘存储 · 自动快照 · 导入导出 · 偏好设置',
    badge: () => '',
    render: renderSettings,
  },
];

let activeModuleId = 'overview';

// ==================== Toast ====================

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 2600);
}

// ==================== Modal & Confirm ====================

let currentModalCloseCb = null;

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  backdrop.classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  if (typeof currentModalCloseCb === 'function') {
    const cb = currentModalCloseCb;
    currentModalCloseCb = null;
    cb();
  }
}

export function openModal({ title, bodyHtml, onMount, onClose, maxWidth = 580 }) {
  const backdrop = document.getElementById('modal-backdrop');
  const dialog = document.getElementById('modal-dialog');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');

  currentModalCloseCb = onClose || null;
  dialog.style.maxWidth = `${maxWidth}px`;
  titleEl.textContent = title || '';
  bodyEl.innerHTML = bodyHtml || '';
  backdrop.classList.remove('hidden');

  if (typeof onMount === 'function') {
    onMount(bodyEl, closeModal);
  }
}

export function confirmDialog({ title = '请确认', message = '', confirmText = '确认', danger = false }) {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (val) => {
      if (resolved) return;
      resolved = true;
      closeModal();
      resolve(val);
    };

    openModal({
      title,
      maxWidth: 420,
      bodyHtml: `
        <div style="font-size:14px;line-height:1.6;color:var(--ink-secondary);">${escapeHtml(message)}</div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="cancel">取消</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">${escapeHtml(confirmText)}</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(false));
        el.querySelector('[data-action="confirm"]').addEventListener('click', () => finish(true));
      },
      onClose() {
        if (!resolved) {
          resolved = true;
          resolve(false);
        }
      },
    });
  });
}

// ==================== Navigation & Shell ====================

export function navigateTo(moduleId) {
  const exists = MODULES.find((m) => m.id === moduleId);
  const nextId = exists ? moduleId : 'overview';
  activeModuleId = nextId;
  if (location.hash !== `#${nextId}`) {
    history.replaceState(null, '', `#${nextId}`);
  }
  renderShell();
  renderActiveView({ animate: true });
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function getContext() {
  return {
    getState,
    saveSection,
    navigateTo,
    openModal,
    closeModal,
    confirmDialog,
    showToast,
    rerender: () => renderActiveView(),
    setHeaderActions(html, bindFn) {
      const slot = document.getElementById('topbar-actions');
      slot.innerHTML = html || '';
      if (typeof bindFn === 'function') bindFn(slot);
    },
  };
}

function renderSidebar() {
  const navEl = document.getElementById('sidebar-nav');
  const state = getState();
  navEl.innerHTML = MODULES.map((m) => {
    const active = m.id === activeModuleId;
    const badge = state ? m.badge(state) : '';
    return `
      <button type="button" class="nav-item ${active ? 'active' : ''}" data-nav="${m.id}" style="--item-accent:${m.accent}">
        <span class="nav-item-left">
          <span class="nav-icon">${icon(m.icon, 17)}</span>
          <span class="nav-label">${m.label}</span>
        </span>
        ${badge ? `<span class="nav-badge">${escapeHtml(badge)}</span>` : ''}
      </button>
    `;
  }).join('');
}

function renderSaveStatus() {
  const { saveStatus, lastSavedAt, connectionLost } = getSaveMeta();
  const el = document.getElementById('save-status');
  const label = el.querySelector('.save-label');
  const banner = document.getElementById('disconnect-banner');

  el.dataset.status = saveStatus;
  if (saveStatus === 'saving') {
    label.textContent = '正在写入硬盘…';
  } else if (saveStatus === 'error') {
    label.textContent = '保存失败，请检查服务';
  } else if (saveStatus === 'saved') {
    const t = formatTimeShort(lastSavedAt);
    label.textContent = t ? `已存盘 ${t}` : '已存盘';
  } else {
    label.textContent = '正在加载…';
  }

  banner.classList.toggle('hidden', !connectionLost);

  const theme = getState()?.settings?.theme === 'dark' ? 'dark' : 'light';
  const themeIcon = icon(theme === 'dark' ? 'sun' : 'moon', 14);
  document.getElementById('theme-toggle-icon').innerHTML = themeIcon;
  document.getElementById('theme-toggle-label').textContent = theme === 'dark' ? '浅色' : '深色';
  const mobileThemeBtn = document.getElementById('mobile-theme-btn');
  if (mobileThemeBtn) {
    mobileThemeBtn.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon', 17);
  }
}

function renderShell() {
  const mod = MODULES.find((m) => m.id === activeModuleId) || MODULES[0];
  document.documentElement.style.setProperty('--active-accent', mod.accent);
  document.getElementById('page-title').textContent = mod.label;
  document.getElementById('page-subtitle').textContent = mod.subtitle();
  renderSidebar();
  renderSaveStatus();
}

function renderActiveView({ animate = false } = {}) {
  const state = getState();
  if (!state) return;
  const mod = MODULES.find((m) => m.id === activeModuleId) || MODULES[0];
  const root = document.getElementById('view-root');
  const slot = document.getElementById('topbar-actions');
  slot.innerHTML = '';
  if (animate) {
    root.classList.remove('view-enter');
    void root.offsetWidth;
    root.classList.add('view-enter');
  }
  mod.render(root, getContext());
  renderSidebar();
  renderSaveStatus();
}

// ==================== Bootstrap ====================

function bindGlobalEvents() {
  document.getElementById('sidebar-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nav]');
    if (!btn) return;
    navigateTo(btn.dataset.nav);
  });

  const toggleTheme = () => {
    const state = getState();
    if (!state) return;
    const nextTheme = state.settings?.theme === 'dark' ? 'light' : 'dark';
    saveSection('settings', (s) => {
      s.theme = nextTheme;
      return s;
    });
  };
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);
  document.getElementById('mobile-theme-btn')?.addEventListener('click', toggleTheme);

  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('modal-backdrop').classList.contains('hidden')) {
      closeModal();
    }
  });

  document.getElementById('retry-connection-btn').addEventListener('click', async () => {
    const ok = await checkConnection();
    if (ok) {
      showToast('已重新连接到本地服务', 'success');
      try {
        await loadInitialData();
        renderActiveView();
      } catch (_) {
        // ignore
      }
    } else {
      showToast('仍无法连接本地服务，请确认启动窗口未关闭', 'error');
    }
  });

  window.addEventListener('hashchange', () => {
    const id = location.hash.replace(/^#/, '');
    if (id && id !== activeModuleId) {
      navigateTo(id);
    }
  });

  subscribe(({ meta }) => {
    renderSidebar();
    renderSaveStatus();
    if (meta?.reason === 'saved' || meta?.reason === 'error') {
      return;
    }
    if (meta?.reason === 'replace' || meta?.reason === 'section') {
      // Skip full re-render on silent inline typing updates
      if (meta.reason === 'section' && meta.key === 'settings') {
        renderActiveView();
      }
    }
  });
}

async function init() {
  bindGlobalEvents();
  const capApp = globalThis.Capacitor?.Plugins?.App;
  if (capApp && typeof capApp.addListener === 'function') {
    capApp.addListener('backButton', () => {
      const backdrop = document.getElementById('modal-backdrop');
      if (backdrop && !backdrop.classList.contains('hidden')) {
        closeModal();
      } else if (activeModuleId !== 'overview') {
        navigateTo('overview');
      } else if (typeof capApp.minimizeApp === 'function') {
        capApp.minimizeApp();
      } else if (typeof capApp.exitApp === 'function') {
        capApp.exitApp();
      }
    });
  }
  const initialHash = location.hash.replace(/^#/, '');
  if (MODULES.some((m) => m.id === initialHash)) {
    activeModuleId = initialHash;
  }
  renderShell();
  try {
    await loadInitialData();
    renderShell();
    renderActiveView();
  } catch (err) {
    document.getElementById('view-root').innerHTML = `
      <div class="card" style="max-width:540px;margin:40px auto;text-align:center;">
        <h2 style="margin-top:0;color:var(--danger);">无法读取本地数据</h2>
        <p class="muted">${escapeHtml(err.message)}</p>
        <p class="small muted">请确认你是通过双击「启动MyLife.bat」打开本应用，且启动窗口保持打开。</p>
        <button type="button" class="btn btn-primary" id="reload-app-btn">重试加载</button>
      </div>
    `;
    document.getElementById('reload-app-btn')?.addEventListener('click', () => location.reload());
  }
}

init();

// Expose month helper if needed by diagnostics
export { getCurrentMonthStr };
