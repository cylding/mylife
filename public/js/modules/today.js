import { icon } from '../icons.js';
import {
  getTodayStr,
  shiftDateStr,
  formatChineseDate,
  uid,
  escapeHtml,
  debounce,
} from '../utils.js';

let selectedDate = getTodayStr();

const PERIODS = [
  { key: 'morning', label: '上午', hint: '适合深度思考与核心工作' },
  { key: 'afternoon', label: '下午', hint: '适合沟通、推进与执行' },
  { key: 'evening', label: '晚上', hint: '适合收尾、运动与复盘' },
  { key: 'anytime', label: '随时', hint: '不限定具体时段' },
];

const PRIORITY_META = {
  high: { label: '高优先', cls: 'badge-danger' },
  medium: { label: '中', cls: '' },
  low: { label: '低', cls: '' },
};

function ensureDay(todayObj, dateStr) {
  if (!todayObj.days) todayObj.days = {};
  if (!todayObj.days[dateStr]) todayObj.days[dateStr] = { tasks: [], reflection: '' };
  return todayObj.days[dateStr];
}

export function rolloverIncompleteTasks(todayObj, fromDateStr, toDateStr) {
  const fromDay = ensureDay(todayObj, fromDateStr);
  const toDay = ensureDay(todayObj, toDateStr);
  const moving = (fromDay.tasks || []).filter((x) => !x.done);
  fromDay.tasks = (fromDay.tasks || []).filter((x) => x.done);
  for (const item of moving) {
    toDay.tasks.push({
      ...item,
      id: uid('task'),
      note: item.note ? `${item.note}（自昨日顺延）` : '自昨日顺延',
    });
  }
  return moving.length;
}

export function renderToday(root, ctx) {
  const state = ctx.getState();
  const isToday = selectedDate === getTodayStr();
  const yesterdayStr = shiftDateStr(selectedDate, -1);

  const dayData = state.today?.days?.[selectedDate] || { tasks: [], reflection: '' };
  const tasks = dayData.tasks || [];
  const focusTasks = tasks.filter((t) => t.isFocus);
  const doneCount = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  const yesterdayTasks = (state.today?.days?.[yesterdayStr]?.tasks || []).filter((t) => !t.done);

  ctx.setHeaderActions(
    `
      <div class="row" style="gap:4px;">
        <button type="button" class="btn btn-secondary btn-sm" id="today-prev-btn">← 前一天</button>
        <input type="date" class="input input-sm" id="today-date-picker" value="${selectedDate}" style="width:144px;" />
        <button type="button" class="btn btn-secondary btn-sm" id="today-next-btn">后一天 →</button>
        ${!isToday ? '<button type="button" class="btn btn-ghost btn-sm" id="today-jump-btn">回到今天</button>' : ''}
      </div>
    `,
    (slot) => {
      slot.querySelector('#today-prev-btn').addEventListener('click', () => {
        selectedDate = shiftDateStr(selectedDate, -1);
        ctx.rerender();
      });
      slot.querySelector('#today-next-btn').addEventListener('click', () => {
        selectedDate = shiftDateStr(selectedDate, 1);
        ctx.rerender();
      });
      slot.querySelector('#today-date-picker').addEventListener('change', (e) => {
        if (e.target.value) {
          selectedDate = e.target.value;
          ctx.rerender();
        }
      });
      slot.querySelector('#today-jump-btn')?.addEventListener('click', () => {
        selectedDate = getTodayStr();
        ctx.rerender();
      });
    },
  );

  root.innerHTML = `
    <div class="row-between card" style="padding:14px 20px;">
      <div>
        <div style="font-size:17px;font-weight:700;">${formatChineseDate(selectedDate)}${isToday ? ' <span class="badge badge-accent">今天</span>' : ''}</div>
        <div class="small muted tabular">已完成 ${doneCount} / ${tasks.length} 项 · 核心重点 ${focusTasks.filter((t) => t.done).length} / ${focusTasks.length}</div>
      </div>
      <div style="width:220px;max-width:40%;">
        <div class="row-between small muted" style="margin-bottom:4px;"><span>完成进度</span><span class="tabular">${pct}%</span></div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%;"></div>
        </div>
      </div>
    </div>

    ${isToday && yesterdayTasks.length > 0 ? `
      <div class="rollover-banner">
        <div class="row" style="gap:10px;">
          ${icon('alert', 18)}
          <div><strong>昨天还有 ${yesterdayTasks.length} 项未完成</strong>：<span class="small">${escapeHtml(yesterdayTasks.slice(0, 2).map((t) => t.title).join('、'))}${yesterdayTasks.length > 2 ? ' 等' : ''}</span></div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="rollover-btn">一键顺延到今天</button>
      </div>
    ` : ''}

    <section class="card mit-panel">
      <div class="card-header" style="margin-bottom:10px;">
        <h2 class="card-title">${icon('star', 17)} 核心重点（建议每天 1～3 件）</h2>
        <span class="small muted">优先推进这些事，今天就算赢</span>
      </div>
      <div class="stack-sm">
        ${focusTasks.length === 0
          ? '<div class="small muted">尚未标出核心重点，可在下方添加任务时勾选「核心重点」，或点击任意任务的星标。</div>'
          : focusTasks.map((t) => renderTaskRow(t)).join('')}
      </div>
    </section>

    <section class="card">
      <form id="today-add-form" class="row-wrap" style="align-items:end;">
        <div class="field" style="flex:1;min-width:220px;">
          <label class="field-label">添加新计划</label>
          <input type="text" class="input" name="title" placeholder="写下今天要推进的具体事项…" required />
        </div>
        <div class="field" style="width:110px;">
          <label class="field-label">时段</label>
          <select name="period" class="select">
            ${PERIODS.map((p) => `<option value="${p.key}">${p.label}</option>`).join('')}
          </select>
        </div>
        <div class="field" style="width:100px;">
          <label class="field-label">优先级</label>
          <select name="priority" class="select">
            <option value="high">高</option>
            <option value="medium" selected>中</option>
            <option value="low">低</option>
          </select>
        </div>
        <label class="row small" style="height:38px;padding:0 6px;cursor:pointer;gap:5px;">
          <input type="checkbox" name="isFocus" /> 核心重点
        </label>
        <button type="submit" class="btn btn-primary" style="height:38px;">${icon('plus', 15)} 加入计划</button>
      </form>
    </section>

    <div class="section-grid-2">
      ${PERIODS.map((p) => {
        const list = tasks.filter((t) => (t.period || 'anytime') === p.key);
        const pDone = list.filter((t) => t.done).length;
        return `
          <section class="card">
            <div class="card-header" style="margin-bottom:10px;">
              <div>
                <h3 class="card-title">${p.label} <span class="badge">${pDone}/${list.length}</span></h3>
                <div class="small muted">${p.hint}</div>
              </div>
            </div>
            <div class="stack-sm">
              ${list.length === 0
                ? '<div class="empty-state" style="padding:18px;">该时段暂无安排</div>'
                : list.map((t) => renderTaskRow(t)).join('')}
            </div>
          </section>
        `;
      }).join('')}
    </div>

    <section class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <h2 class="card-title">今日小结 / 复盘</h2>
        <span class="small muted" id="reflection-hint">输入后自动存盘</span>
      </div>
      <textarea class="textarea" id="today-reflection" rows="4" placeholder="记录今天的收获、卡点，或者明天最需要注意的一件事…">${escapeHtml(dayData.reflection || '')}</textarea>
    </section>
  `;

  // Rollover yesterday tasks
  root.querySelector('#rollover-btn')?.addEventListener('click', () => {
    let movedCount = 0;
    ctx.saveSection('today', (t) => {
      movedCount = rolloverIncompleteTasks(t, yesterdayStr, selectedDate);
      return t;
    });
    ctx.showToast(`已将 ${movedCount || yesterdayTasks.length} 项任务顺延到今天`, 'success');
    ctx.rerender();
  });

  // Add task
  root.querySelector('#today-add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    ctx.saveSection('today', (t) => {
      const day = ensureDay(t, selectedDate);
      day.tasks.push({
        id: uid('task'),
        title,
        period: fd.get('period') || 'anytime',
        priority: fd.get('priority') || 'medium',
        isFocus: e.target.isFocus.checked,
        done: false,
        note: '',
        createdAt: new Date().toISOString(),
      });
      return t;
    });
    ctx.rerender();
  });

  // Task actions
  root.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggle;
      ctx.saveSection('today', (t) => {
        const day = ensureDay(t, selectedDate);
        const target = day.tasks.find((x) => x.id === id);
        if (target) target.done = !target.done;
        return t;
      });
      ctx.rerender();
    });
  });

  root.querySelectorAll('[data-star]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.star;
      ctx.saveSection('today', (t) => {
        const day = ensureDay(t, selectedDate);
        const target = day.tasks.find((x) => x.id === id);
        if (target) target.isFocus = !target.isFocus;
        return t;
      });
      ctx.rerender();
    });
  });

  root.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.edit;
      const task = (ctx.getState().today?.days?.[selectedDate]?.tasks || []).find((x) => x.id === id);
      if (!task) return;
      ctx.openModal({
        title: '编辑计划事项',
        bodyHtml: `
          <form id="edit-task-form" class="stack">
            <div class="field">
              <label class="field-label">标题</label>
              <input type="text" name="title" class="input" value="${escapeHtml(task.title)}" required />
            </div>
            <div class="form-grid-3">
              <div class="field">
                <label class="field-label">时段</label>
                <select name="period" class="select">
                  ${PERIODS.map((p) => `<option value="${p.key}" ${task.period === p.key ? 'selected' : ''}>${p.label}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label">优先级</label>
                <select name="priority" class="select">
                  <option value="high" ${task.priority === 'high' ? 'selected' : ''}>高</option>
                  <option value="medium" ${task.priority === 'medium' ? 'selected' : ''}>中</option>
                  <option value="low" ${task.priority === 'low' ? 'selected' : ''}>低</option>
                </select>
              </div>
              <div class="field" style="justify-content:flex-end;">
                <label class="row small" style="height:38px;cursor:pointer;gap:6px;">
                  <input type="checkbox" name="isFocus" ${task.isFocus ? 'checked' : ''} /> 设为核心重点
                </label>
              </div>
            </div>
            <div class="field">
              <label class="field-label">补充备注</label>
              <textarea name="note" class="textarea" rows="3">${escapeHtml(task.note || '')}</textarea>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-close>取消</button>
              <button type="submit" class="btn btn-primary">保存</button>
            </div>
          </form>
        `,
        onMount(el, close) {
          el.querySelector('[data-close]').addEventListener('click', close);
          el.querySelector('#edit-task-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const title = String(fd.get('title') || '').trim();
            if (!title) return;
            ctx.saveSection('today', (t) => {
              const day = ensureDay(t, selectedDate);
              const target = day.tasks.find((x) => x.id === id);
              if (target) {
                target.title = title;
                target.period = fd.get('period');
                target.priority = fd.get('priority');
                target.isFocus = e.target.isFocus.checked;
                target.note = String(fd.get('note') || '').trim();
              }
              return t;
            });
            close();
            ctx.rerender();
          });
        },
      });
    });
  });

  root.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.del;
      const ok = await ctx.confirmDialog({
        title: '删除任务',
        message: '确定从这一天删除该任务吗？',
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      ctx.saveSection('today', (t) => {
        const day = ensureDay(t, selectedDate);
        day.tasks = day.tasks.filter((x) => x.id !== id);
        return t;
      });
      ctx.rerender();
    });
  });

  // Auto-save reflection
  const refEl = root.querySelector('#today-reflection');
  const hintEl = root.querySelector('#reflection-hint');
  const saveReflection = debounce((val) => {
    ctx.saveSection(
      'today',
      (t) => {
        const day = ensureDay(t, selectedDate);
        day.reflection = val;
        return t;
      },
      { silent: true },
    ).then((res) => {
      if (hintEl) hintEl.textContent = res?.ok ? '已自动保存' : '保存失败';
    });
  }, 450);
  refEl.addEventListener('input', () => {
    if (hintEl) hintEl.textContent = '正在保存…';
    saveReflection(refEl.value);
  });
}

function renderTaskRow(t) {
  const pm = PRIORITY_META[t.priority] || PRIORITY_META.medium;
  return `
    <div class="task-row ${t.done ? 'done' : ''} ${t.isFocus ? 'focus' : ''}">
      <button type="button" class="check-circle ${t.done ? 'checked' : ''}" data-toggle="${escapeHtml(t.id)}" aria-label="切换完成">
        ${t.done ? icon('check', 12) : ''}
      </button>
      <div class="task-body">
        <div class="task-title">${escapeHtml(t.title)}</div>
        <div class="row-wrap small muted" style="margin-top:2px;">
          ${t.priority === 'high' ? `<span class="badge ${pm.cls}">${pm.label}</span>` : ''}
          ${t.note ? `<span>${escapeHtml(t.note)}</span>` : ''}
        </div>
      </div>
      <div class="row" style="gap:2px;flex-shrink:0;">
        <button type="button" class="icon-btn ${t.isFocus ? 'active' : ''}" data-star="${escapeHtml(t.id)}" title="${t.isFocus ? '取消核心重点' : '设为核心重点'}">${icon('star', 14)}</button>
        <button type="button" class="icon-btn" data-edit="${escapeHtml(t.id)}" title="编辑">${icon('edit', 14)}</button>
        <button type="button" class="icon-btn danger" data-del="${escapeHtml(t.id)}" title="删除">${icon('trash', 14)}</button>
      </div>
    </div>
  `;
}
