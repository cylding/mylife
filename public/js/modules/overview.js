import { icon } from '../icons.js';
import {
  getTodayStr,
  getCurrentMonthStr,
  getWeekdayKey,
  getWeekDateRange,
  getGreeting,
  formatMoney,
  uid,
  escapeHtml,
  clamp,
} from '../utils.js';
import { CUSTOM_CATEGORY_VALUE, resolveExpenseCategory } from './finance.js';

let showArchivedMemos = false;

function ensureTodayDay(todayObj, dateStr) {
  if (!todayObj.days) todayObj.days = {};
  if (!todayObj.days[dateStr]) todayObj.days[dateStr] = { tasks: [], reflection: '' };
  return todayObj.days[dateStr];
}

function ensureDietDay(dietObj, dateStr) {
  if (!dietObj.days) dietObj.days = {};
  if (!dietObj.days[dateStr]) {
    dietObj.days[dateStr] = {
      waterCups: 0,
      meals: {
        breakfast: { planned: '', actual: '', checked: false, calories: null, protein: null },
        lunch: { planned: '', actual: '', checked: false, calories: null, protein: null },
        dinner: { planned: '', actual: '', checked: false, calories: null, protein: null },
        snack: { planned: '', actual: '', checked: false, calories: null, protein: null },
      },
    };
  }
  return dietObj.days[dateStr];
}

export function computeOverviewData(state, todayStr = getTodayStr(), monthStr = getCurrentMonthStr()) {
  const weekRange = getWeekDateRange(todayStr);

  // 1. Today's tasks
  const todayDay = state.today?.days?.[todayStr] || { tasks: [], reflection: '' };
  const tasks = [...(todayDay.tasks || [])].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (!!a.isFocus !== !!b.isFocus) return a.isFocus ? -1 : 1;
    return 0;
  });
  const doneCount = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  // 2. Quick memos
  const allMemos = state.memos || [];
  const activeMemos = allMemos.filter((m) => !m.archived);
  const archivedMemos = allMemos.filter((m) => m.archived);
  const sortMemos = (list) =>
    [...list].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return (b.updatedAt || b.createdAt || '') > (a.updatedAt || a.createdAt || '') ? 1 : -1;
    });

  // 3. Fitness summary
  const weekLogs = (state.fitness?.logs || []).filter((l) => l.date >= weekRange.start && l.date <= weekRange.end);
  const todayPlan = state.fitness?.weeklyPlan?.[getWeekdayKey(todayStr)] || { label: '休息恢复', type: 'rest' };
  const latestWeight = [...(state.fitness?.weights || [])].sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;

  // 4. Diet summary
  const todayDiet = state.diet?.days?.[todayStr] || { waterCups: 0, meals: {} };
  const waterGoal = Number(state.settings?.dailyWaterGoal) || 8;
  const waterCups = Number(todayDiet.waterCups) || 0;
  const checkedMeals = ['breakfast', 'lunch', 'dinner', 'snack'].filter((k) => todayDiet.meals?.[k]?.checked).length;

  // 5. Finance summary (EXCLUSIVELY EXPENSES)
  const expenses = state.finance?.expenses || [];
  const todayExpense = Math.round(
    expenses
      .filter((e) => e.date === todayStr)
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0) * 100,
  ) / 100;
  const monthExpense = Math.round(
    expenses
      .filter((e) => (e.date || '').startsWith(monthStr))
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0) * 100,
  ) / 100;
  const budget = Number(state.settings?.monthlyExpenseBudget) || 0;
  const budgetPct = budget > 0 ? clamp(Math.round((monthExpense / budget) * 100), 0, 100) : 0;
  const budgetClass =
    budget > 0 && monthExpense > budget ? 'danger' : budget > 0 && monthExpense >= budget * 0.8 ? 'warning' : 'success';

  return {
    weekRange,
    tasks,
    doneCount,
    pct,
    activeMemos: sortMemos(activeMemos),
    archivedMemos: sortMemos(archivedMemos),
    archivedCount: archivedMemos.length,
    weekLogs,
    todayPlan,
    latestWeight,
    waterGoal,
    waterCups,
    checkedMeals,
    todayExpense,
    monthExpense,
    budget,
    budgetPct,
    budgetClass,
  };
}

export function renderOverview(root, ctx) {
  const state = ctx.getState();
  const todayStr = getTodayStr();
  const monthStr = getCurrentMonthStr();
  const {
    weekRange,
    tasks,
    doneCount,
    pct,
    activeMemos,
    archivedMemos,
    archivedCount,
    weekLogs,
    todayPlan,
    latestWeight,
    waterGoal,
    waterCups,
    checkedMeals,
    todayExpense,
    monthExpense,
    budget,
    budgetPct,
    budgetClass,
  } = computeOverviewData(state, todayStr, monthStr);
  const visibleMemos = showArchivedMemos ? archivedMemos : activeMemos;

  // Header quick actions
  ctx.setHeaderActions(
    `
      <button type="button" class="btn btn-secondary btn-sm" data-quick="expense">${icon('plus', 14)} 记一笔支出</button>
      <button type="button" class="btn btn-primary btn-sm" data-quick="task">${icon('plus', 14)} 记今日事项</button>
    `,
    (slot) => {
      slot.querySelector('[data-quick="expense"]').addEventListener('click', () => openQuickExpenseModal(ctx));
      slot.querySelector('[data-quick="task"]').addEventListener('click', () => {
        const input = root.querySelector('#overview-task-input');
        if (input) input.focus();
      });
    },
  );

  const periodLabel = { morning: '上午', afternoon: '下午', evening: '晚上', anytime: '随时' };

  root.innerHTML = `
    <div class="row-between" style="flex-wrap:wrap;gap:10px;padding:2px 2px 0;">
      <div style="font-size:19px;font-weight:700;letter-spacing:-0.02em;">${getGreeting()}，欢迎回到你的专属空间</div>
      <div class="badge badge-accent">本周 ${weekRange.start.slice(5)} ~ ${weekRange.end.slice(5)}</div>
    </div>

    <div class="overview-top-grid">
      <section class="card bento-today-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${icon('today', 17)} 今日计划</h2>
            <div class="card-subtitle tabular">已完成 ${doneCount} / ${tasks.length} 项（${pct}%）</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-goto="today">进入今日详情 ${icon('arrowRight', 13)}</button>
        </div>

        <div class="progress-track progress-track-sm" style="margin-bottom:12px;">
          <div class="progress-fill" style="width:${pct}%;"></div>
        </div>

        <form class="row" id="overview-task-form" style="margin-bottom:12px;">
          <input type="text" class="input input-sm" id="overview-task-input" placeholder="快速添加一项今天要做的事，回车保存…" />
          <label class="row small muted" style="white-space:nowrap;cursor:pointer;gap:4px;">
            <input type="checkbox" id="overview-task-focus" /> 重点
          </label>
          <button type="submit" class="btn btn-primary btn-sm">添加</button>
        </form>

        <div class="overview-flat-list">
          ${tasks.length === 0
            ? '<div class="empty-state">今天还没有安排任务，先写下最重要的 1～3 件事吧。</div>'
            : tasks.slice(0, 8).map((t) => `
              <div class="task-row ${t.done ? 'done' : ''} ${t.isFocus ? 'focus' : ''}">
                <button type="button" class="check-circle ${t.done ? 'checked' : ''}" data-toggle-task="${escapeHtml(t.id)}" aria-label="切换完成">
                  ${t.done ? icon('check', 12) : ''}
                </button>
                <div class="task-body">
                  <div class="task-title">${escapeHtml(t.title)}</div>
                  <div class="row-wrap small muted" style="margin-top:2px;">
                    ${t.isFocus ? '<span class="badge badge-warning">重点</span>' : ''}
                    <span>${periodLabel[t.period] || '随时'}</span>
                    ${t.note ? `<span>· ${escapeHtml(t.note)}</span>` : ''}
                  </div>
                </div>
              </div>
            `).join('')}
          ${tasks.length > 8 ? `<div class="small muted" style="text-align:center;padding-top:4px;">还有 ${tasks.length - 8} 项，点击右上角进入完整视图</div>` : ''}
        </div>
      </section>

      <section class="card bento-memo-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${icon('pin', 17)} 快速备忘</h2>
            <div class="card-subtitle">随手记下灵感、临时待查或提醒</div>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" id="toggle-memo-archive">
            ${showArchivedMemos ? `查看当前 (${activeMemos.length})` : `归档 (${archivedCount})`}
          </button>
        </div>

        ${!showArchivedMemos ? `
          <form class="stack-sm" id="overview-memo-form" style="margin-bottom:12px;">
            <div class="row">
              <input type="text" class="input input-sm" id="overview-memo-input" placeholder="记一句想法或备忘，回车即可保存…" />
              <button type="submit" class="btn btn-primary btn-sm">记下</button>
            </div>
          </form>
        ` : ''}

        <div class="stack-sm" style="max-height:310px;overflow-y:auto;">
          ${visibleMemos.length === 0
            ? `<div class="empty-state">${showArchivedMemos ? '暂无归档备忘' : '还没有快速备忘，想到什么就随手记下来。'}</div>`
            : visibleMemos.map((m) => `
              <div class="memo-item ${m.pinned ? 'pinned' : ''}">
                <div class="memo-text">${escapeHtml(m.text)}</div>
                <div class="row" style="gap:2px;flex-shrink:0;">
                  ${!m.archived ? `<button type="button" class="icon-btn ${m.pinned ? 'active' : ''}" data-pin-memo="${escapeHtml(m.id)}" title="${m.pinned ? '取消置顶' : '置顶'}">${icon('pin', 14)}</button>` : ''}
                  <button type="button" class="icon-btn" data-edit-memo="${escapeHtml(m.id)}" title="编辑">${icon('edit', 14)}</button>
                  <button type="button" class="icon-btn" data-archive-memo="${escapeHtml(m.id)}" title="${m.archived ? '恢复' : '归档'}">${m.archived ? icon('refresh', 14) : icon('check', 14)}</button>
                  <button type="button" class="icon-btn danger" data-del-memo="${escapeHtml(m.id)}" title="删除">${icon('trash', 14)}</button>
                </div>
              </div>
            `).join('')}
        </div>
      </section>
    </div>

    <div class="section-grid-3">
      <div class="summary-card" data-goto="fitness" style="--card-accent:var(--accent-fitness);">
        <div class="summary-card-head">
          <div class="summary-card-title"><span class="summary-card-icon">${icon('fitness', 17)}</span>健身计划</div>
          <span class="badge summary-status-tag">本周已练 ${weekLogs.length} 次</span>
        </div>
        <div class="summary-stat" style="font-size:20px;">${escapeHtml(todayPlan.label)}</div>
        <div class="summary-lines">
          <div class="muted">${latestWeight ? `最新体重：${latestWeight.weightKg} kg（${latestWeight.date}）` : '暂未记录体重'}</div>
        </div>
      </div>

      <div class="summary-card" data-goto="diet" style="--card-accent:var(--accent-diet);">
        <div class="summary-card-head">
          <div class="summary-card-title"><span class="summary-card-icon">${icon('diet', 17)}</span>饮食计划</div>
          <button type="button" class="btn btn-xs summary-water-btn" id="overview-add-water" style="z-index:2;">${icon('water', 12)} +1 杯</button>
        </div>
        <div class="summary-stat">${waterCups} / ${waterGoal} <span class="small muted" style="font-weight:500;">杯水</span></div>
        <div class="summary-lines">
          <div>今日三餐/加餐已达标 ${checkedMeals} / 4 餐</div>
          <div class="progress-track progress-track-sm" style="margin-top:4px;--active-accent:var(--accent-diet);">
            <div class="progress-fill" style="width:${clamp(Math.round((waterCups / waterGoal) * 100), 0, 100)}%;"></div>
          </div>
        </div>
      </div>

      <div class="summary-card" data-goto="finance" style="--card-accent:var(--accent-finance);">
        <div class="summary-card-head">
          <div class="summary-card-title"><span class="summary-card-icon">${icon('finance', 17)}</span>财务记录</div>
          <span class="badge summary-status-tag ${budget > 0 && monthExpense > budget ? 'badge-danger' : ''}">${budget > 0 ? `预算 ${budgetPct}%` : '仅记支出'}</span>
        </div>
        <div class="summary-stat">${formatMoney(todayExpense)} <span class="small muted" style="font-weight:500;">今日支出</span></div>
        <div class="summary-lines">
          <div class="tabular">本月累计支出：<strong>${formatMoney(monthExpense)}</strong>${budget > 0 ? ` / ${formatMoney(budget)}` : ''}</div>
          ${budget > 0 ? `
            <div class="progress-track progress-track-sm" style="margin-top:4px;">
              <div class="progress-fill ${budgetClass}" style="width:${budgetPct}%;"></div>
            </div>
          ` : '<div class="muted">可在「数据与设置」中设置月度支出预算</div>'}
        </div>
      </div>
    </div>
  `;

  // Navigation clicks
  root.querySelectorAll('[data-goto]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('#overview-add-water')) return;
      ctx.navigateTo(el.dataset.goto);
    });
  });

  // Add water quick button
  root.querySelector('#overview-add-water')?.addEventListener('click', (e) => {
    e.stopPropagation();
    ctx.saveSection('diet', (d) => {
      const day = ensureDietDay(d, todayStr);
      day.waterCups = (Number(day.waterCups) || 0) + 1;
      return d;
    });
    ctx.showToast('已记录 +1 杯饮水', 'success');
    ctx.rerender();
  });

  // Quick add task
  root.querySelector('#overview-task-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = root.querySelector('#overview-task-input');
    const title = input.value.trim();
    if (!title) return;
    const isFocus = root.querySelector('#overview-task-focus').checked;
    ctx.saveSection('today', (t) => {
      const day = ensureTodayDay(t, todayStr);
      day.tasks.push({
        id: uid('task'),
        title,
        period: 'anytime',
        isFocus,
        priority: isFocus ? 'high' : 'medium',
        done: false,
        note: '',
        createdAt: new Date().toISOString(),
      });
      return t;
    });
    ctx.showToast('已加入今日计划', 'success');
    ctx.rerender();
  });

  // Toggle task done
  root.querySelectorAll('[data-toggle-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleTask;
      ctx.saveSection('today', (t) => {
        const day = ensureTodayDay(t, todayStr);
        const target = day.tasks.find((x) => x.id === id);
        if (target) target.done = !target.done;
        return t;
      });
      ctx.rerender();
    });
  });

  // Memo archive toggle
  root.querySelector('#toggle-memo-archive')?.addEventListener('click', () => {
    showArchivedMemos = !showArchivedMemos;
    ctx.rerender();
  });

  // Add memo
  root.querySelector('#overview-memo-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = root.querySelector('#overview-memo-input');
    const text = input.value.trim();
    if (!text) return;
    const now = new Date().toISOString();
    ctx.saveSection('memos', (list) => {
      list.unshift({
        id: uid('memo'),
        text,
        pinned: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      });
      return list;
    });
    ctx.rerender();
  });

  // Pin memo
  root.querySelectorAll('[data-pin-memo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.pinMemo;
      ctx.saveSection('memos', (list) => {
        const m = list.find((x) => x.id === id);
        if (m) m.pinned = !m.pinned;
        return list;
      });
      ctx.rerender();
    });
  });

  // Archive / restore memo
  root.querySelectorAll('[data-archive-memo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.archiveMemo;
      ctx.saveSection('memos', (list) => {
        const m = list.find((x) => x.id === id);
        if (m) {
          m.archived = !m.archived;
          if (m.archived) m.pinned = false;
        }
        return list;
      });
      ctx.rerender();
    });
  });

  // Delete memo
  root.querySelectorAll('[data-del-memo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delMemo;
      const ok = await ctx.confirmDialog({
        title: '删除备忘',
        message: '确定删除这条快速备忘吗？',
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      ctx.saveSection('memos', (list) => list.filter((x) => x.id !== id));
      ctx.rerender();
    });
  });

  // Edit memo
  root.querySelectorAll('[data-edit-memo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.editMemo;
      const memo = (ctx.getState().memos || []).find((x) => x.id === id);
      if (!memo) return;
      ctx.openModal({
        title: '编辑快速备忘',
        bodyHtml: `
          <form id="edit-memo-form" class="stack">
            <div class="field">
              <label class="field-label">内容</label>
              <textarea class="textarea" name="text" rows="4" required>${escapeHtml(memo.text)}</textarea>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-close>取消</button>
              <button type="submit" class="btn btn-primary">保存修改</button>
            </div>
          </form>
        `,
        onMount(el, close) {
          el.querySelector('[data-close]').addEventListener('click', close);
          el.querySelector('#edit-memo-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const text = e.target.text.value.trim();
            if (!text) return;
            ctx.saveSection('memos', (list) => {
              const target = list.find((x) => x.id === id);
              if (target) {
                target.text = text;
                target.updatedAt = new Date().toISOString();
              }
              return list;
            });
            close();
            ctx.showToast('备忘已更新', 'success');
            ctx.rerender();
          });
        },
      });
    });
  });
}

function openQuickExpenseModal(ctx) {
  const settings = ctx.getState().settings || {};
  const categories = settings.expenseCategories || ['餐饮', '交通', '日用', '其他'];
  const paymentMethods = settings.paymentMethods || ['微信支付', '支付宝', '银行卡', '现金'];
  const todayStr = getTodayStr();

  ctx.openModal({
    title: '快速记一笔支出',
    maxWidth: 460,
    bodyHtml: `
      <form id="quick-exp-form" class="stack">
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label">金额（元）</label>
            <input type="number" step="0.01" min="0.01" name="amount" class="input amount-input" placeholder="0.00" required autofocus />
          </div>
          <div class="field">
            <label class="field-label">日期</label>
            <input type="date" name="date" class="input" value="${todayStr}" required />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label">支出费用类型</label>
            <select name="category" id="quick-exp-cat-select" class="select">
              ${categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
              <option value="${CUSTOM_CATEGORY_VALUE}">+ 自定义类型…</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label">支付方式</label>
            <select name="paymentMethod" class="select">
              ${paymentMethods.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field hidden" id="quick-exp-custom-wrap">
          <label class="field-label">自定义支出费用类型</label>
          <input type="text" id="quick-exp-custom-cat" class="input" placeholder="输入自定义费用类型，如：咖啡、宠物" />
        </div>
        <div class="field">
          <label class="field-label">备注（选填）</label>
          <input type="text" name="note" class="input" placeholder="例如：午餐轻食、地铁通勤" />
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>取消</button>
          <button type="submit" class="btn btn-primary" style="--active-accent:var(--accent-finance);">保存支出</button>
        </div>
      </form>
    `,
    onMount(el, close) {
      const catSel = el.querySelector('#quick-exp-cat-select');
      const customWrap = el.querySelector('#quick-exp-custom-wrap');
      const customInput = el.querySelector('#quick-exp-custom-cat');
      catSel.addEventListener('change', () => {
        const isCustom = catSel.value === CUSTOM_CATEGORY_VALUE;
        customWrap.classList.toggle('hidden', !isCustom);
        if (isCustom) customInput.focus();
      });
      el.querySelector('[data-close]').addEventListener('click', close);
      el.querySelector('#quick-exp-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const amount = Number(fd.get('amount'));
        if (!(amount > 0)) return;
        const catResult = resolveExpenseCategory({
          selectedCategory: catSel.value,
          customCategory: customInput.value,
          existingCategories: categories,
        });
        if (!catResult.ok) {
          ctx.showToast(catResult.error, 'error');
          customInput.focus();
          return;
        }
        if (catResult.added) {
          ctx.saveSection('settings', (s) => {
            s.expenseCategories = catResult.nextCategories;
            return s;
          });
        }
        ctx.saveSection('finance', (f) => {
          f.expenses.push({
            id: uid('exp'),
            date: fd.get('date') || todayStr,
            amount: Math.round(amount * 100) / 100,
            category: catResult.category,
            paymentMethod: fd.get('paymentMethod'),
            note: String(fd.get('note') || '').trim(),
            createdAt: new Date().toISOString(),
          });
          return f;
        });
        close();
        ctx.showToast(`已记支出 ${formatMoney(amount)}`, 'success');
        ctx.rerender();
      });
    },
  });
}
