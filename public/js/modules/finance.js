import { icon } from '../icons.js';
import {
  getTodayStr,
  getCurrentMonthStr,
  shiftMonthStr,
  formatMonthLabel,
  formatChineseDate,
  getDaysElapsedInMonth,
  formatMoney,
  uid,
  escapeHtml,
  clamp,
} from '../utils.js';

// STRICTLY DAILY EXPENSES ONLY — No income, no balance, no accounts.

let selectedMonth = getCurrentMonthStr();
let filterCategory = 'all';
let filterDate = '';
let searchText = '';
let entryCategory = '';
let ledgerExpanded = false;

export const LEDGER_COLLAPSE_LIMIT = 10;
export const CUSTOM_CATEGORY_VALUE = '__custom__';
const CATEGORY_PALETTE = ['#2a7b69', '#c96a3b', '#b87333', '#3a8d5b', '#4d879e', '#7f8f8c'];

export function filterExpenses(allExpenses = [], { selectedMonth: month = '', filterCategory: cat = 'all', filterDate: date = '', searchText: search = '' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  return allExpenses.filter((e) => {
    if (date) {
      if (e.date !== date) return false;
    } else if (month) {
      if (!(e.date || '').startsWith(month)) return false;
    }
    if (cat && cat !== 'all' && e.category !== cat) return false;
    if (q) {
      const hay = `${e.category || ''} ${e.paymentMethod || ''} ${e.note || ''} ${e.date || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function paginateLedgerGroups(visibleExpenses = [], { limit = LEDGER_COLLAPSE_LIMIT, expanded = false, fallbackDate = getTodayStr() } = {}) {
  const sorted = [...visibleExpenses].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || '') > (a.createdAt || '') ? 1 : -1;
  });

  // Compute full per-day sums & counts across ALL visible items so subtotals remain exact even when collapsed
  const fullDayTotals = new Map();
  const fullDayCounts = new Map();
  for (const e of sorted) {
    const d = e.date || fallbackDate;
    fullDayTotals.set(d, round2((fullDayTotals.get(d) || 0) + (Number(e.amount) || 0)));
    fullDayCounts.set(d, (fullDayCounts.get(d) || 0) + 1);
  }

  const totalCount = sorted.length;
  const isTruncated = !expanded && totalCount > limit;
  const displayed = isTruncated ? sorted.slice(0, limit) : sorted;
  const hiddenCount = totalCount - displayed.length;

  const groupsMap = new Map();
  for (const e of displayed) {
    const d = e.date || fallbackDate;
    if (!groupsMap.has(d)) groupsMap.set(d, []);
    groupsMap.get(d).push(e);
  }

  const groups = [...groupsMap.entries()].map(([dateStr, items]) => {
    const totalDayCount = fullDayCounts.get(dateStr) || items.length;
    return {
      dateStr,
      items,
      totalDayCount,
      daySum: fullDayTotals.get(dateStr) || 0,
      isDayPartiallyTruncated: items.length < totalDayCount,
    };
  });

  return {
    groups,
    totalCount,
    displayedCount: displayed.length,
    hiddenCount,
    isTruncated,
  };
}

export function resolveExpenseCategory({ selectedCategory, customCategory, existingCategories = [] }) {
  if (selectedCategory === CUSTOM_CATEGORY_VALUE) {
    const trimmed = String(customCategory || '').trim();
    if (!trimmed) {
      return { ok: false, error: '请输入自定义支出费用类型' };
    }
    const exists = existingCategories.includes(trimmed);
    return {
      ok: true,
      category: trimmed,
      added: !exists,
      nextCategories: exists ? [...existingCategories] : [...existingCategories, trimmed],
    };
  }
  const fallback = existingCategories[0] || '其他';
  const cat = String(selectedCategory || fallback).trim() || fallback;
  return {
    ok: true,
    category: cat,
    added: false,
    nextCategories: [...existingCategories],
  };
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function sanitizeBudgetAmount(rawVal) {
  if (rawVal === '' || rawVal === null || rawVal === undefined) {
    return { ok: false, error: '请输入有效预算金额（输入 0 表示不限制）' };
  }
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: '预算金额必须是大于或等于 0 的数字' };
  }
  return { ok: true, value: round2(num) };
}

export function computeFinanceStats(expenses = [], todayStr = getTodayStr(), monthStr = getCurrentMonthStr(), budget = 0) {
  const monthExpenses = expenses.filter((e) => (e.date || '').startsWith(monthStr));
  const todayTotal = round2(
    expenses
      .filter((e) => e.date === todayStr)
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0),
  );
  const monthTotal = round2(
    monthExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0),
  );
  const daysElapsed = Math.max(1, getDaysElapsedInMonth(monthStr));
  const dailyAvg = round2(monthTotal / daysElapsed);

  const safeBudget = Number(budget) || 0;
  const budgetPct = safeBudget > 0 ? clamp(Math.round((monthTotal / safeBudget) * 100), 0, 100) : 0;
  const budgetLeft = round2(safeBudget - monthTotal);
  const budgetBarClass =
    safeBudget > 0 && monthTotal > safeBudget
      ? 'danger'
      : safeBudget > 0 && monthTotal >= safeBudget * 0.8
        ? 'warning'
        : 'success';

  const catTotals = {};
  for (const e of monthExpenses) {
    const key = e.category || '其他';
    catTotals[key] = round2((catTotals[key] || 0) + (Number(e.amount) || 0));
  }
  const catRows = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);

  return {
    monthExpenses,
    todayTotal,
    monthTotal,
    daysElapsed,
    dailyAvg,
    budget: safeBudget,
    budgetPct,
    budgetLeft,
    budgetBarClass,
    catRows,
  };
}

export function groupExpensesByDay(expenses = [], fallbackDate = getTodayStr()) {
  const sorted = [...expenses].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || '') > (a.createdAt || '') ? 1 : -1;
  });
  const groupsMap = new Map();
  for (const e of sorted) {
    const d = e.date || fallbackDate;
    if (!groupsMap.has(d)) groupsMap.set(d, []);
    groupsMap.get(d).push(e);
  }
  return [...groupsMap.entries()].map(([dateStr, items]) => ({
    dateStr,
    items,
    daySum: round2(items.reduce((acc, e) => acc + (Number(e.amount) || 0), 0)),
  }));
}

export function renderFinance(root, ctx) {
  const state = ctx.getState();
  const settings = state.settings || {};
  const categories = settings.expenseCategories || ['餐饮', '交通', '日用', '学习', '其他'];
  const paymentMethods = settings.paymentMethods || ['微信支付', '支付宝', '银行卡', '现金'];
  const budget = Number(settings.monthlyExpenseBudget) || 0;
  const todayStr = getTodayStr();

  if (!entryCategory || !categories.includes(entryCategory)) {
    entryCategory = categories[0] || '餐饮';
  }

  const allExpenses = state.finance?.expenses || [];
  const {
    monthExpenses,
    todayTotal,
    monthTotal,
    dailyAvg,
    budgetPct,
    budgetLeft,
    budgetBarClass,
    catRows,
  } = computeFinanceStats(allExpenses, todayStr, selectedMonth, budget);

  const catColorMap = new Map();
  catRows.forEach(([cat], idx) => {
    catColorMap.set(cat, CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]);
  });
  const getCategoryColor = (cat) => {
    const key = cat || '其他';
    if (catColorMap.has(key)) return catColorMap.get(key);
    const presetIdx = categories.indexOf(key);
    if (presetIdx >= 0) return CATEGORY_PALETTE[presetIdx % CATEGORY_PALETTE.length];
    return CATEGORY_PALETTE[CATEGORY_PALETTE.length - 1];
  };

  // Filtered ledger list (supports exact cross-month date lookup + category + keyword)
  const visible = filterExpenses(allExpenses, {
    selectedMonth,
    filterCategory,
    filterDate,
    searchText,
  });

  const ledgerPage = paginateLedgerGroups(visible, {
    limit: LEDGER_COLLAPSE_LIMIT,
    expanded: ledgerExpanded,
    fallbackDate: todayStr,
  });
  const { groups, totalCount, displayedCount, hiddenCount, isTruncated } = ledgerPage;

  ctx.setHeaderActions(
    `
      <div class="row" style="gap:4px;">
        <button type="button" class="btn btn-secondary btn-sm" id="fin-prev-month">← 上月</button>
        <span class="badge badge-accent" style="padding:5px 12px;font-size:13px;">${formatMonthLabel(selectedMonth)}</span>
        <button type="button" class="btn btn-secondary btn-sm" id="fin-next-month">下月 →</button>
        ${selectedMonth !== getCurrentMonthStr() ? '<button type="button" class="btn btn-ghost btn-sm" id="fin-cur-month">回到本月</button>' : ''}
      </div>
    `,
    (slot) => {
      slot.querySelector('#fin-prev-month').addEventListener('click', () => {
        selectedMonth = shiftMonthStr(selectedMonth, -1);
        filterCategory = 'all';
        filterDate = '';
        ledgerExpanded = false;
        ctx.rerender();
      });
      slot.querySelector('#fin-next-month').addEventListener('click', () => {
        selectedMonth = shiftMonthStr(selectedMonth, 1);
        filterCategory = 'all';
        filterDate = '';
        ledgerExpanded = false;
        ctx.rerender();
      });
      slot.querySelector('#fin-cur-month')?.addEventListener('click', () => {
        selectedMonth = getCurrentMonthStr();
        filterCategory = 'all';
        filterDate = '';
        ledgerExpanded = false;
        ctx.rerender();
      });
    },
  );

  root.innerHTML = `
    <div class="section-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">今日支出</div>
        <div class="kpi-value">${formatMoney(todayTotal)}</div>
        <div class="kpi-meta">${formatChineseDate(todayStr).split(' ')[0]}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${formatMonthLabel(selectedMonth)}累计支出</div>
        <div class="kpi-value">${formatMoney(monthTotal)}</div>
        <div class="kpi-meta tabular">共 ${monthExpenses.length} 笔 · 日均 ${formatMoney(dailyAvg)}</div>
      </div>
      <div class="kpi-card">
        <div class="row-between">
          <div class="kpi-label">月度支出预算</div>
          <div class="row" style="gap:6px;">
            ${budget > 0 ? `<span class="badge ${budgetLeft < 0 ? 'badge-danger' : budgetPct >= 80 ? 'badge-warning' : 'badge-success'}">${budgetPct}%</span>` : '<span class="badge">未设预算</span>'}
            <button type="button" class="btn btn-ghost btn-xs" id="fin-edit-budget-btn" title="自定义月度支出预算">${icon('edit', 12)} ${budget > 0 ? '修改' : '自定义预算'}</button>
          </div>
        </div>
        <div class="kpi-value" style="font-size:21px;">
          ${budget > 0
            ? (budgetLeft >= 0 ? `剩 ${formatMoney(budgetLeft)}` : `超支 ${formatMoney(Math.abs(budgetLeft))}`)
            : '无限制'}
        </div>
        ${budget > 0 ? `
          <div class="progress-track progress-track-sm" style="margin-top:6px;">
            <div class="progress-fill ${budgetBarClass}" style="width:${budgetPct}%;"></div>
          </div>
          <div class="kpi-meta tabular">预算上限 ${formatMoney(budget)}</div>
        ` : '<div class="kpi-meta">点击右上角「自定义预算」设定本月上限</div>'}
      </div>
    </div>

    <section class="card expense-entry-card stack" style="padding:16px 20px;gap:10px;">
      <form id="fin-add-form" class="expense-form-row">
        <div class="field">
          <label class="field-label">金额（元）</label>
          <input type="number" step="0.01" min="0.01" name="amount" id="fin-amount-input" class="input amount-input" placeholder="0.00" required />
        </div>
        <div class="field">
          <label class="field-label">支出费用类型</label>
          <select name="category" id="fin-category-select" class="select">
            ${categories.map((c) => `<option value="${escapeHtml(c)}" ${entryCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            <option value="${CUSTOM_CATEGORY_VALUE}">+ 自定义类型…</option>
          </select>
        </div>
        <div class="field">
          <label class="field-label">日期</label>
          <input type="date" name="date" class="input" value="${todayStr}" required />
        </div>
        <div class="field">
          <label class="field-label">支付方式</label>
          <select name="paymentMethod" class="select">
            ${paymentMethods.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field-label">备注（选填）</label>
          <input type="text" name="note" class="input" placeholder="例如：午餐轻食、地铁、采购水果" />
        </div>
        <button type="submit" class="btn btn-primary">记下支出</button>
      </form>
      <div class="field hidden" id="fin-custom-cat-wrap" style="max-width:320px;">
        <label class="field-label">自定义支出费用类型</label>
        <input type="text" id="fin-custom-category" class="input input-sm" placeholder="输入类型名称，如：宠物、咖啡、礼物" />
      </div>
    </section>

    <div class="finance-lower-grid">
      <section class="card stack-sm" style="padding:18px 20px;align-self:start;">
        <div class="row-between" style="margin-bottom:4px;">
          <h2 class="card-title">本月分类占比</h2>
          ${filterCategory !== 'all' ? `<button type="button" class="btn btn-ghost btn-xs" id="clear-cat-filter">清除：${escapeHtml(filterCategory)}</button>` : '<span class="small muted">点分类筛选</span>'}
        </div>
        ${catRows.length === 0
          ? '<div class="small muted" style="padding:12px 0;">本月还没有支出记录。</div>'
          : catRows.map(([cat, amt]) => {
            const pct = monthTotal > 0 ? Math.round((amt / monthTotal) * 100) : 0;
            const barColor = getCategoryColor(cat);
            return `
              <div class="cat-bar-row ${filterCategory === cat ? 'active' : ''}" data-filter-cat="${escapeHtml(cat)}">
                <div class="row-between" style="font-size:12.5px;">
                  <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;">
                    <i style="width:8px;height:8px;border-radius:50%;background:${barColor};display:inline-block;"></i>
                    ${escapeHtml(cat)}
                  </span>
                  <span class="tabular"><strong>${formatMoney(amt)}</strong> <span class="muted small">${pct}%</span></span>
                </div>
                <div class="progress-track progress-track-sm">
                  <div class="progress-fill" style="width:${pct}%;background:${barColor};"></div>
                </div>
              </div>
            `;
          }).join('')}
      </section>

      <section class="stack" style="gap:12px;min-width:0;">
        <div class="row-between" style="flex-wrap:wrap;gap:10px;">
          <div class="row-wrap" style="gap:8px;">
            <h2 class="card-title">每日支出明细</h2>
            <span class="badge tabular">${isTruncated ? `显示 ${displayedCount} / ${totalCount} 笔` : `${totalCount} 笔`}</span>
            ${filterDate ? `<span class="badge badge-accent tabular">日期：${escapeHtml(filterDate)}</span>` : ''}
          </div>
          <div class="row-wrap" style="gap:6px;">
            <input type="date" class="input input-sm" id="fin-date-filter" value="${escapeHtml(filterDate)}" title="按具体日期查找支出明细" style="width:144px;" />
            ${filterDate ? '<button type="button" class="btn btn-ghost btn-xs" id="fin-clear-date">清除日期</button>' : ''}
            <input type="text" class="input input-sm" id="fin-search" placeholder="搜索备注、分类或支付方式…" value="${escapeHtml(searchText)}" style="width:190px;" />
            ${searchText ? '<button type="button" class="btn btn-ghost btn-xs" id="fin-clear-search">清除</button>' : ''}
          </div>
        </div>

        ${groups.length === 0
          ? '<div class="empty-state">当前条件下没有支出记录，在上方输入金额即可快速记账。</div>'
          : groups.map(({ dateStr, items, totalDayCount, daySum, isDayPartiallyTruncated }) => {
            return `
              <div class="day-ledger-group">
                <div class="day-ledger-head">
                  <span class="tabular">${formatChineseDate(dateStr)}</span>
                  <span class="tabular">当日小计：<strong>${formatMoney(daySum)}</strong>（${isDayPartiallyTruncated ? `当前显示 ${items.length}/${totalDayCount} 笔` : `${totalDayCount} 笔`}）</span>
                </div>
                ${items.map((e) => `
                  <div class="expense-row">
                    <span class="badge expense-cat-badge" style="--cat-color:${getCategoryColor(e.category || '其他')};">${escapeHtml(e.category || '其他')}</span>
                    <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(e.note || '日常支出')}</div>
                    <span class="small muted expense-pay-col">${escapeHtml(e.paymentMethod || '')}</span>
                    <span class="expense-amount">${formatMoney(e.amount)}</span>
                    <div class="row" style="gap:2px;">
                      <button type="button" class="icon-btn" data-edit-exp="${escapeHtml(e.id)}" style="width:26px;height:26px;" title="编辑">${icon('edit', 13)}</button>
                      <button type="button" class="icon-btn danger" data-del-exp="${escapeHtml(e.id)}" style="width:26px;height:26px;" title="删除">${icon('trash', 13)}</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `;
          }).join('')}

        ${isTruncated ? `
          <div style="text-align:center;">
            <button type="button" class="btn btn-secondary btn-sm" id="fin-toggle-expand-btn">展开全部明细（还有 ${hiddenCount} 条，共 ${totalCount} 条）</button>
          </div>
        ` : (ledgerExpanded && totalCount > LEDGER_COLLAPSE_LIMIT ? `
          <div style="text-align:center;">
            <button type="button" class="btn btn-ghost btn-sm" id="fin-toggle-expand-btn">收起明细（仅展示前 ${LEDGER_COLLAPSE_LIMIT} 条）</button>
          </div>
        ` : '')}
      </section>
    </div>
  `;

  // Custom monthly budget modal
  root.querySelector('#fin-edit-budget-btn')?.addEventListener('click', () => {
    const currentBudget = Number(ctx.getState().settings?.monthlyExpenseBudget) || 0;
    ctx.openModal({
      title: '自定义月度支出预算',
      maxWidth: 440,
      bodyHtml: `
        <form id="fin-budget-form" class="stack">
          <div class="field">
            <label class="field-label">月度预算金额（元，输入 0 表示不限制）</label>
            <input type="number" step="0.01" min="0" name="monthlyExpenseBudget" id="fin-budget-input" class="input amount-input" value="${currentBudget}" required autofocus />
          </div>
          <div class="stack-sm">
            <span class="small muted">快捷填充：</span>
            <div class="pill-group">
              ${[1500, 3000, 5000, 8000, 0].map((v) => `
                <button type="button" class="pill" data-preset-budget="${v}">${v === 0 ? '不限制 (0)' : `¥${v.toLocaleString('zh-CN')}`}</button>
              `).join('')}
            </div>
          </div>
          <div class="small muted">修改后立即同步至「首页总览」与「数据与设置」。</div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close>取消</button>
            <button type="submit" class="btn btn-primary">保存预算</button>
          </div>
        </form>
      `,
      onMount(el, close) {
        const input = el.querySelector('#fin-budget-input');
        el.querySelector('[data-close]').addEventListener('click', close);
        el.querySelectorAll('[data-preset-budget]').forEach((pb) => {
          pb.addEventListener('click', () => {
            input.value = pb.dataset.presetBudget;
            input.focus();
          });
        });
        el.querySelector('#fin-budget-form').addEventListener('submit', (e) => {
          e.preventDefault();
          const check = sanitizeBudgetAmount(input.value);
          if (!check.ok) {
            ctx.showToast(check.error, 'error');
            return;
          }
          ctx.saveSection('settings', (s) => {
            s.monthlyExpenseBudget = check.value;
            return s;
          });
          close();
          ctx.showToast(check.value > 0 ? `月度支出预算已设为 ${formatMoney(check.value)}` : '已设为不限制月度预算', 'success');
          ctx.rerender();
        });
      },
    });
  });

  // Category quick pills & dropdown bidirectional sync
  const catSelect = root.querySelector('#fin-category-select');
  const customCatWrap = root.querySelector('#fin-custom-cat-wrap');
  const customCatInput = root.querySelector('#fin-custom-category');

  const syncCustomCatVisibility = () => {
    const isCustom = catSelect.value === CUSTOM_CATEGORY_VALUE;
    customCatWrap.classList.toggle('hidden', !isCustom);
    if (isCustom) customCatInput.focus();
  };

  catSelect.addEventListener('change', () => {
    if (catSelect.value !== CUSTOM_CATEGORY_VALUE) {
      entryCategory = catSelect.value;
    }
    root.querySelectorAll('[data-pick-cat]').forEach((b) => {
      b.classList.toggle('active', b.dataset.pickCat === catSelect.value);
    });
    syncCustomCatVisibility();
  });

  root.querySelectorAll('[data-pick-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      entryCategory = btn.dataset.pickCat;
      catSelect.value = entryCategory;
      root.querySelectorAll('[data-pick-cat]').forEach((b) => b.classList.toggle('active', b === btn));
      syncCustomCatVisibility();
    });
  });

  // Add expense
  root.querySelector('#fin-add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const amount = Number(fd.get('amount'));
    if (!(amount > 0)) return;
    const catResult = resolveExpenseCategory({
      selectedCategory: catSelect.value,
      customCategory: customCatInput.value,
      existingCategories: categories,
    });
    if (!catResult.ok) {
      ctx.showToast(catResult.error, 'error');
      customCatInput.focus();
      return;
    }
    if (catResult.added) {
      ctx.saveSection('settings', (s) => {
        s.expenseCategories = catResult.nextCategories;
        return s;
      });
    }
    entryCategory = catResult.category;
    const date = String(fd.get('date') || todayStr);
    ctx.saveSection('finance', (f) => {
      f.expenses.push({
        id: uid('exp'),
        date,
        amount: round2(amount),
        category: catResult.category,
        paymentMethod: fd.get('paymentMethod'),
        note: String(fd.get('note') || '').trim(),
        createdAt: new Date().toISOString(),
      });
      return f;
    });
    selectedMonth = date.slice(0, 7);
    ctx.showToast(catResult.added ? `已新增类型「${catResult.category}」并记支出 ${formatMoney(amount)}` : `已记录支出 ${formatMoney(amount)}`, 'success');
    ctx.rerender();
    setTimeout(() => document.getElementById('fin-amount-input')?.focus(), 20);
  });

  // Filter by category bar click
  root.querySelectorAll('[data-filter-cat]').forEach((row) => {
    row.addEventListener('click', () => {
      const cat = row.dataset.filterCat;
      filterCategory = filterCategory === cat ? 'all' : cat;
      ctx.rerender();
    });
  });
  root.querySelector('#clear-cat-filter')?.addEventListener('click', () => {
    filterCategory = 'all';
    ctx.rerender();
  });

  root.querySelector('#fin-date-filter')?.addEventListener('change', (e) => {
    filterDate = e.target.value || '';
    if (filterDate) {
      selectedMonth = filterDate.slice(0, 7);
    }
    ledgerExpanded = false;
    ctx.rerender();
  });
  root.querySelector('#fin-clear-date')?.addEventListener('click', () => {
    filterDate = '';
    ledgerExpanded = false;
    ctx.rerender();
  });

  root.querySelector('#fin-search').addEventListener('change', (e) => {
    searchText = e.target.value.trim();
    ledgerExpanded = false;
    ctx.rerender();
  });
  root.querySelector('#fin-clear-search')?.addEventListener('click', () => {
    searchText = '';
    ledgerExpanded = false;
    ctx.rerender();
  });

  root.querySelector('#fin-toggle-expand-btn')?.addEventListener('click', () => {
    ledgerExpanded = !ledgerExpanded;
    ctx.rerender();
  });

  // Delete expense
  root.querySelectorAll('[data-del-exp]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delExp;
      const ok = await ctx.confirmDialog({
        title: '删除支出',
        message: '确定删除这笔支出记录吗？',
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      ctx.saveSection('finance', (f) => {
        f.expenses = f.expenses.filter((x) => x.id !== id);
        return f;
      });
      ctx.rerender();
    });
  });

  // Edit expense
  root.querySelectorAll('[data-edit-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const exp = allExpenses.find((x) => x.id === btn.dataset.editExp);
      if (!exp) return;
      ctx.openModal({
        title: '编辑支出记录',
        maxWidth: 460,
        bodyHtml: `
          <form id="edit-exp-form" class="stack">
            <div class="form-grid-2">
              <div class="field">
                <label class="field-label">金额（元）</label>
                <input type="number" step="0.01" min="0.01" name="amount" class="input amount-input" value="${exp.amount}" required />
              </div>
              <div class="field">
                <label class="field-label">日期</label>
                <input type="date" name="date" class="input" value="${escapeHtml(exp.date)}" required />
              </div>
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label class="field-label">支出费用类型</label>
                <select name="category" id="edit-exp-cat-select" class="select">
                  ${categories.map((c) => `<option value="${escapeHtml(c)}" ${exp.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                  <option value="${CUSTOM_CATEGORY_VALUE}">+ 自定义类型…</option>
                </select>
              </div>
              <div class="field">
                <label class="field-label">支付方式</label>
                <select name="paymentMethod" class="select">
                  ${paymentMethods.map((p) => `<option value="${escapeHtml(p)}" ${exp.paymentMethod === p ? 'selected' : ''}>${escapeHtml(p)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="field hidden" id="edit-exp-custom-wrap">
              <label class="field-label">自定义支出费用类型</label>
              <input type="text" id="edit-exp-custom-cat" class="input" placeholder="输入自定义费用类型" />
            </div>
            <div class="field">
              <label class="field-label">备注</label>
              <input type="text" name="note" class="input" value="${escapeHtml(exp.note || '')}" />
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-close>取消</button>
              <button type="submit" class="btn btn-primary">保存修改</button>
            </div>
          </form>
        `,
        onMount(el, close) {
          const editCatSel = el.querySelector('#edit-exp-cat-select');
          const editCustomWrap = el.querySelector('#edit-exp-custom-wrap');
          const editCustomInput = el.querySelector('#edit-exp-custom-cat');
          editCatSel.addEventListener('change', () => {
            const isCustom = editCatSel.value === CUSTOM_CATEGORY_VALUE;
            editCustomWrap.classList.toggle('hidden', !isCustom);
            if (isCustom) editCustomInput.focus();
          });
          el.querySelector('[data-close]').addEventListener('click', close);
          el.querySelector('#edit-exp-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const amount = Number(fd.get('amount'));
            if (!(amount > 0)) return;
            const catResult = resolveExpenseCategory({
              selectedCategory: editCatSel.value,
              customCategory: editCustomInput.value,
              existingCategories: categories,
            });
            if (!catResult.ok) {
              ctx.showToast(catResult.error, 'error');
              editCustomInput.focus();
              return;
            }
            if (catResult.added) {
              ctx.saveSection('settings', (s) => {
                s.expenseCategories = catResult.nextCategories;
                return s;
              });
            }
            ctx.saveSection('finance', (f) => {
              const target = f.expenses.find((x) => x.id === exp.id);
              if (target) {
                target.amount = round2(amount);
                target.date = String(fd.get('date') || exp.date);
                target.category = catResult.category;
                target.paymentMethod = fd.get('paymentMethod');
                target.note = String(fd.get('note') || '').trim();
              }
              return f;
            });
            close();
            ctx.showToast('支出记录已更新', 'success');
            ctx.rerender();
          });
        },
      });
    });
  });
}
