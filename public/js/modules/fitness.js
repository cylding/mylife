import { icon } from '../icons.js';
import {
  getTodayStr,
  getCurrentMonthStr,
  shiftMonthStr,
  formatMonthLabel,
  getWeekDateRange,
  getWeekdayKey,
  getWeekdayShort,
  formatShortChineseDate,
  pad2,
  uid,
  escapeHtml,
} from '../utils.js';

const WEEK_ORDER = ['1', '2', '3', '4', '5', '6', '0'];
const TYPE_META = {
  strength: { label: '力量', cls: 'badge-accent' },
  cardio: { label: '有氧', cls: 'badge-warning' },
  mixed: { label: '综合', cls: 'badge-success' },
  rest: { label: '休息', cls: '' },
};
const FEELING_META = {
  good: '状态很好',
  normal: '正常完成',
  tired: '略微疲惫',
};
const TIME_SLOTS = [
  { key: 'morning', short: '早', label: '早上' },
  { key: 'noon', short: '中', label: '中午' },
  { key: 'evening', short: '晚', label: '晚上' },
];
const TIME_SLOT_LABEL = Object.fromEntries(TIME_SLOTS.map((s) => [s.key, s.label]));

export function normalizeDaySlots(slots = {}) {
  const src = slots && typeof slots === 'object' ? slots : {};
  return {
    morning: typeof src.morning === 'string' ? src.morning.trim() : '',
    noon: typeof src.noon === 'string' ? src.noon.trim() : '',
    evening: typeof src.evening === 'string' ? src.evening.trim() : '',
  };
}

export function getFilledDaySlots(planItem = {}) {
  const normalized = normalizeDaySlots(planItem?.slots);
  return TIME_SLOTS
    .filter((s) => normalized[s.key])
    .map((s) => ({ ...s, text: normalized[s.key] }));
}

export function computeFitnessSummary(fitnessData = {}, todayStr = getTodayStr(), monthStr = getCurrentMonthStr()) {
  const todayKey = getWeekdayKey(todayStr);
  const weekRange = getWeekDateRange(todayStr);
  const plan = fitnessData.weeklyPlan || {};
  const todayPlan = plan[todayKey] || { label: '休息恢复', type: 'rest' };
  const logs = [...(fitnessData.logs || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  const weights = [...(fitnessData.weights || [])].sort((a, b) => (a.date > b.date ? 1 : -1));

  const weekCount = logs.filter((l) => l.date >= weekRange.start && l.date <= weekRange.end).length;
  const monthLogs = logs.filter((l) => (l.date || '').startsWith(monthStr));
  const monthCount = monthLogs.length;
  const monthMinutes = monthLogs.reduce((acc, l) => acc + (Number(l.durationMin) || 0), 0);
  const latestWeight = weights.length ? weights[weights.length - 1] : null;
  const prevWeight = weights.length >= 2 ? weights[weights.length - 2] : null;
  const weightDelta = latestWeight && prevWeight ? +(Number(latestWeight.weightKg) - Number(prevWeight.weightKg)).toFixed(1) : null;

  return {
    todayKey,
    weekRange,
    plan,
    todayPlan,
    logs,
    weights,
    weekCount,
    monthCount,
    monthMinutes,
    latestWeight,
    prevWeight,
    weightDelta,
  };
}

export function buildFitnessCalendarMonth(fitnessData = {}, monthStr = getCurrentMonthStr(), todayStr = getTodayStr()) {
  const [y, m] = monthStr.split('-').map(Number);
  const year = y || new Date().getFullYear();
  const month = m || new Date().getMonth() + 1;
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDay = new Date(year, month - 1, 1).getDay(); // 0=Sun..6=Sat
  const firstWeekdayOffset = firstDay === 0 ? 6 : firstDay - 1; // Mon=0..Sun=6

  const plan = fitnessData.weeklyPlan || {};
  const logsByDate = new Map();
  for (const l of fitnessData.logs || []) {
    if (!l?.date || !l.date.startsWith(monthStr)) continue;
    if (!logsByDate.has(l.date)) logsByDate.set(l.date, []);
    logsByDate.get(l.date).push(l);
  }

  let checkedDays = 0;
  let missedDays = 0;
  let restDays = 0;
  let upcomingDays = 0;

  const days = [];
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const dateStr = `${year}-${pad2(month)}-${pad2(dayNum)}`;
    const weekdayKey = getWeekdayKey(dateStr);
    const planItem = plan[weekdayKey] || { label: '休息恢复', type: 'rest', note: '' };
    const dayLogs = logsByDate.get(dateStr) || [];
    const planType = planItem.type || 'rest';

    let status;
    if (dayLogs.length > 0) {
      status = 'checked';
      checkedDays += 1;
    } else if (planType === 'rest') {
      status = 'rest';
      restDays += 1;
    } else if (dateStr <= todayStr) {
      status = 'missed';
      missedDays += 1;
    } else {
      status = 'upcoming';
      upcomingDays += 1;
    }

    days.push({
      dateStr,
      dayNum,
      weekdayKey,
      planLabel: planItem.label || '休息恢复',
      planType,
      planNote: planItem.note || '',
      slots: getFilledDaySlots(planItem),
      logs: dayLogs,
      status,
    });
  }

  return {
    monthStr,
    firstWeekdayOffset,
    days,
    stats: { checkedDays, missedDays, restDays, upcomingDays },
  };
}

export function renderFitness(root, ctx) {
  const f = ctx.getState().fitness || { weeklyPlan: {}, logs: [], weights: [] };
  const todayStr = getTodayStr();
  const monthStr = getCurrentMonthStr();
  const {
    todayKey,
    weekRange,
    plan,
    todayPlan,
    logs,
    weights,
    weekCount,
    monthCount,
    monthMinutes,
    latestWeight,
    weightDelta,
  } = computeFitnessSummary(f, todayStr, monthStr);

  ctx.setHeaderActions(
    `
      <button type="button" class="btn btn-secondary btn-sm" id="fit-calendar-btn">${icon('calendar', 14)} 训练日历</button>
      <button type="button" class="btn btn-secondary btn-sm" id="fit-quick-today-btn">按今日计划记录</button>
      <button type="button" class="btn btn-primary btn-sm" id="fit-new-log-btn">${icon('plus', 14)} 记录训练</button>
    `,
    (slot) => {
      slot.querySelector('#fit-calendar-btn').addEventListener('click', () => openFitnessCalendarModal(ctx, monthStr));
      slot.querySelector('#fit-new-log-btn').addEventListener('click', () => openWorkoutModal(ctx, null));
      slot.querySelector('#fit-quick-today-btn').addEventListener('click', () => {
        openWorkoutModal(ctx, {
          date: todayStr,
          title: todayPlan.label,
          type: todayPlan.type === 'rest' ? 'cardio' : todayPlan.type,
          durationMin: todayPlan.type === 'cardio' ? 30 : 45,
          feeling: 'good',
          notes: '',
          exercises: todayPlan.type === 'cardio'
            ? [{ id: uid('ex'), kind: 'cardio', name: todayPlan.label, durationMin: 30, distanceKm: 5 }]
            : [{ id: uid('ex'), kind: 'strength', name: '', sets: 4, reps: '10', weightKg: 0 }],
        }, true);
      });
    },
  );

  const todaySlots = getFilledDaySlots(todayPlan);

  root.innerHTML = `
    <div class="section-grid-4">
      <div class="kpi-card">
        <div class="kpi-label">本周训练打卡</div>
        <div class="kpi-value">${weekCount} <span class="small muted" style="font-weight:500;">次</span></div>
        <div class="kpi-meta">${weekRange.start.slice(5)} ~ ${weekRange.end.slice(5)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">本月累计训练</div>
        <div class="kpi-value">${monthCount} <span class="small muted" style="font-weight:500;">次</span></div>
        <div class="kpi-meta tabular">共 ${monthMinutes} 分钟</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">今日训练安排</div>
        <div class="kpi-value" style="font-size:18px;">${escapeHtml(todayPlan.label)}</div>
        <div class="kpi-meta">${TYPE_META[todayPlan.type]?.label || '休息'}${todaySlots.length ? ` · ${todaySlots.map((s) => `${s.short}:${escapeHtml(s.text)}`).join(' / ')}` : ''}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">最新体重</div>
        <div class="kpi-value">${latestWeight ? `${latestWeight.weightKg} <span class="small muted" style="font-weight:500;">kg</span>` : '—'}</div>
        <div class="kpi-meta tabular">${weightDelta !== null ? `较上次 ${weightDelta > 0 ? `+${weightDelta}` : weightDelta} kg` : (latestWeight ? latestWeight.date : '暂无记录')}</div>
      </div>
    </div>

    <section class="card">
      <div class="card-header" style="margin-bottom:10px;">
        <div>
          <h2 class="card-title">每周训练分化安排</h2>
          <div class="card-subtitle">点击任意一天即可修改该日的训练主题与类型</div>
        </div>
      </div>
      <div class="week-split-grid">
        ${WEEK_ORDER.map((k) => {
          const item = plan[k] || { label: '休息', type: 'rest', note: '' };
          const isToday = k === todayKey;
          const tm = TYPE_META[item.type] || TYPE_META.rest;
          const filledSlots = getFilledDaySlots(item);
          return `
            <div class="day-split-card ${isToday ? 'is-today' : ''} ${item.type === 'rest' ? 'is-rest' : ''}" data-edit-day="${k}">
              <div class="row-between">
                <span class="small" style="font-weight:700;">${getWeekdayShort(k)}${isToday ? ' · 今天' : ''}</span>
                <span class="badge ${tm.cls}" style="font-size:10.5px;padding:1px 6px;">${tm.label}</span>
              </div>
              <div style="font-weight:600;font-size:13px;margin-top:2px;">${escapeHtml(item.label)}</div>
              ${filledSlots.length ? `
                <div class="stack-sm" style="gap:2px;margin-top:3px;">
                  ${filledSlots.map((s) => `<div class="small muted" style="font-size:11px;line-height:1.3;"><strong>${s.short}</strong>：${escapeHtml(s.text)}</div>`).join('')}
                </div>
              ` : ''}
              ${item.note ? `<div class="small muted" style="font-size:11.5px;line-height:1.35;">${escapeHtml(item.note)}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <div class="fitness-bottom-grid">
      <section class="card stack">
        <div class="card-header" style="margin-bottom:4px;">
          <h2 class="card-title">训练日志（${logs.length}）</h2>
          <span class="small muted">支持力量（组/次/kg）与有氧（分钟/km）</span>
        </div>
        ${logs.length === 0
          ? '<div class="empty-state">还没有训练记录，点击右上角「记录训练」开始打卡吧。</div>'
          : logs.map((l) => {
            const tm = TYPE_META[l.type] || TYPE_META.strength;
            return `
              <div class="card-subtle stack-sm">
                <div class="row-between">
                  <div class="row-wrap" style="gap:6px;">
                    <span class="badge ${tm.cls}">${tm.label}</span>
                    ${l.timeSlot && TIME_SLOT_LABEL[l.timeSlot] ? `<span class="badge">${TIME_SLOT_LABEL[l.timeSlot]}</span>` : ''}
                    <strong style="font-size:14.5px;">${escapeHtml(l.title || '未命名训练')}</strong>
                    <span class="small muted tabular">${formatShortChineseDate(l.date)} · ${l.durationMin || 0} 分钟</span>
                    <span class="badge">${FEELING_META[l.feeling] || '正常完成'}</span>
                  </div>
                  <div class="row" style="gap:2px;">
                    <button type="button" class="icon-btn" data-edit-log="${escapeHtml(l.id)}">${icon('edit', 14)}</button>
                    <button type="button" class="icon-btn danger" data-del-log="${escapeHtml(l.id)}">${icon('trash', 14)}</button>
                  </div>
                </div>
                ${(l.exercises || []).length > 0 ? `
                  <div class="stack-sm" style="margin-top:4px;gap:4px;">
                    ${l.exercises.map((ex) => ex.kind === 'cardio'
                      ? `<div class="small tabular">· <strong>${escapeHtml(ex.name || '有氧运动')}</strong>：${ex.durationMin || 0} 分钟${ex.distanceKm ? ` / ${ex.distanceKm} km` : ''}</div>`
                      : `<div class="small tabular">· <strong>${escapeHtml(ex.name || '力量动作')}</strong>：${ex.sets || 0} 组 × ${escapeHtml(ex.reps || '0')} 次${ex.weightKg ? ` @ ${ex.weightKg} kg` : ''}</div>`).join('')}
                  </div>
                ` : ''}
                ${l.notes ? `<div class="small muted">${escapeHtml(l.notes)}</div>` : ''}
              </div>
            `;
          }).join('')}
      </section>

      <section class="card stack">
        <div class="card-header" style="margin-bottom:2px;">
          <h2 class="card-title">体重变化曲线</h2>
          <span class="small muted tabular">共 ${weights.length} 条记录</span>
        </div>

        <form id="weight-add-form" class="row-wrap" style="align-items:end;gap:8px;">
          <div class="field" style="width:130px;">
            <label class="small muted">日期</label>
            <input type="date" name="date" class="input input-sm" value="${todayStr}" required />
          </div>
          <div class="field" style="width:94px;">
            <label class="small muted">体重 (kg)</label>
            <input type="number" step="0.1" min="20" max="250" name="weightKg" class="input input-sm" placeholder="70.5" required />
          </div>
          <div class="field" style="flex:1;min-width:100px;">
            <label class="small muted">备注</label>
            <input type="text" name="note" class="input input-sm" placeholder="晨起空腹" />
          </div>
          <button type="submit" class="btn btn-primary btn-sm" style="height:31px;">记录</button>
        </form>

        <div class="card-subtle" style="padding:10px 8px;">
          ${renderWeightSvg(weights)}
        </div>

        <div class="stack-sm" style="max-height:220px;overflow-y:auto;">
          ${[...weights].reverse().slice(0, 10).map((w) => `
            <div class="row-between" style="padding:6px 8px;border-bottom:1px solid var(--border);">
              <div class="small">
                <span class="tabular muted">${escapeHtml(w.date)}</span>
                <strong class="tabular" style="margin-left:8px;">${w.weightKg} kg</strong>
                ${w.note ? `<span class="muted" style="margin-left:6px;">· ${escapeHtml(w.note)}</span>` : ''}
              </div>
              <button type="button" class="icon-btn danger" data-del-weight="${escapeHtml(w.id)}" style="width:24px;height:24px;">${icon('trash', 13)}</button>
            </div>
          `).join('')}
        </div>
      </section>
    </div>
  `;

  // Edit weekly plan day
  root.querySelectorAll('[data-edit-day]').forEach((el) => {
    el.addEventListener('click', () => {
      const key = el.dataset.editDay;
      const cur = plan[key] || { label: '', type: 'rest', note: '', slots: {} };
      const curSlots = normalizeDaySlots(cur.slots);
      ctx.openModal({
        title: `编辑${getWeekdayShort(key)}训练安排`,
        maxWidth: 460,
        bodyHtml: `
          <form id="day-plan-form" class="stack">
            <div class="field">
              <label class="field-label">训练主题</label>
              <input type="text" name="label" class="input" value="${escapeHtml(cur.label)}" placeholder="例如：胸肩三头 / 户外慢跑" required />
            </div>
            <div class="field">
              <label class="field-label">类型</label>
              <select name="type" class="select">
                <option value="strength" ${cur.type === 'strength' ? 'selected' : ''}>力量训练</option>
                <option value="cardio" ${cur.type === 'cardio' ? 'selected' : ''}>有氧运动</option>
                <option value="mixed" ${cur.type === 'mixed' ? 'selected' : ''}>综合训练</option>
                <option value="rest" ${cur.type === 'rest' ? 'selected' : ''}>休息恢复</option>
              </select>
            </div>
            <div class="card-subtle stack-sm">
              <div class="field-label">早 / 中 / 晚分段锻炼安排（选填）</div>
              <div class="field">
                <label class="small muted">早上</label>
                <input type="text" name="slotMorning" class="input input-sm" value="${escapeHtml(curSlots.morning)}" placeholder="例如：晨跑 20 分钟 / 拉伸（可留空）" />
              </div>
              <div class="field">
                <label class="small muted">中午</label>
                <input type="text" name="slotNoon" class="input input-sm" value="${escapeHtml(curSlots.noon)}" placeholder="例如：快走 / 办公室肩颈放松（可留空）" />
              </div>
              <div class="field">
                <label class="small muted">晚上</label>
                <input type="text" name="slotEvening" class="input input-sm" value="${escapeHtml(curSlots.evening)}" placeholder="例如：上肢力量 45 分钟（可留空）" />
              </div>
            </div>
            <div class="field">
              <label class="field-label">备注提示</label>
              <input type="text" name="note" class="input" value="${escapeHtml(cur.note || '')}" />
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-close>取消</button>
              <button type="submit" class="btn btn-primary">保存</button>
            </div>
          </form>
        `,
        onMount(mEl, close) {
          mEl.querySelector('[data-close]').addEventListener('click', close);
          mEl.querySelector('#day-plan-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            ctx.saveSection('fitness', (fit) => {
              fit.weeklyPlan[key] = {
                label: String(fd.get('label') || '').trim(),
                type: fd.get('type'),
                note: String(fd.get('note') || '').trim(),
                slots: normalizeDaySlots({
                  morning: fd.get('slotMorning'),
                  noon: fd.get('slotNoon'),
                  evening: fd.get('slotEvening'),
                }),
              };
              return fit;
            });
            close();
            ctx.showToast('周计划已更新', 'success');
            ctx.rerender();
          });
        },
      });
    });
  });

  // Add / delete weight
  root.querySelector('#weight-add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const weightKg = Number(fd.get('weightKg'));
    if (!(weightKg > 0)) return;
    ctx.saveSection('fitness', (fit) => {
      fit.weights.push({
        id: uid('w'),
        date: String(fd.get('date') || todayStr),
        weightKg,
        note: String(fd.get('note') || '').trim(),
      });
      return fit;
    });
    ctx.showToast(`已记录体重 ${weightKg} kg`, 'success');
    ctx.rerender();
  });

  root.querySelectorAll('[data-del-weight]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delWeight;
      ctx.saveSection('fitness', (fit) => {
        fit.weights = fit.weights.filter((x) => x.id !== id);
        return fit;
      });
      ctx.rerender();
    });
  });

  // Edit / delete workout log
  root.querySelectorAll('[data-edit-log]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const log = logs.find((x) => x.id === btn.dataset.editLog);
      if (log) openWorkoutModal(ctx, log, false);
    });
  });

  root.querySelectorAll('[data-del-log]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await ctx.confirmDialog({
        title: '删除训练日志',
        message: '确定删除这次训练记录吗？',
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      const id = btn.dataset.delLog;
      ctx.saveSection('fitness', (fit) => {
        fit.logs = fit.logs.filter((x) => x.id !== id);
        return fit;
      });
      ctx.rerender();
    });
  });
}

export function renderWeightSvg(weights) {
  if (weights.length === 0) {
    return '<div class="empty-state" style="border:0;padding:28px 10px;">记录至少 2 次体重后将自动生成趋势折线图</div>';
  }
  const sorted = weights.slice(-20);
  const w = 360;
  const h = 165;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const vals = sorted.map((d) => Number(d.weightKg));
  const minRaw = Math.min(...vals);
  const maxRaw = Math.max(...vals);
  const minV = Math.floor((minRaw - 0.5) * 2) / 2;
  const maxV = Math.ceil((maxRaw + 0.5) * 2) / 2;
  const spanV = Math.max(1, maxV - minV);

  const pts = sorted.map((d, idx) => {
    const x = sorted.length === 1 ? (padL + w - padR) / 2 : padL + (idx / (sorted.length - 1)) * (w - padL - padR);
    const y = padT + ((maxV - Number(d.weightKg)) / spanV) * (h - padT - padB);
    return { x, y, ...d };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = pts.length > 1
    ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${h - padB} L ${pts[0].x.toFixed(1)} ${h - padB} Z`
    : '';

  return `
    <svg class="svg-chart" viewBox="0 0 ${w} ${h}">
      <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="3 3" />
      <line x1="${padL}" y1="${(padT + h - padB) / 2}" x2="${w - padR}" y2="${(padT + h - padB) / 2}" stroke="var(--border)" stroke-dasharray="3 3" />
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="var(--border-strong)" />
      <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10">${maxV.toFixed(1)}</text>
      <text x="${padL - 6}" y="${(padT + h - padB) / 2 + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10">${((maxV + minV) / 2).toFixed(1)}</text>
      <text x="${padL - 6}" y="${h - padB + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="10">${minV.toFixed(1)}</text>
      ${areaPath ? `<path d="${areaPath}" fill="color-mix(in srgb, var(--accent-fitness) 14%, transparent)" />` : ''}
      ${pts.length > 1 ? `<path d="${linePath}" fill="none" stroke="var(--accent-fitness)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />` : ''}
      ${pts.map((p) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="var(--surface)" stroke="var(--accent-fitness)" stroke-width="2">
          <title>${p.date}: ${p.weightKg} kg</title>
        </circle>
      `).join('')}
      <text x="${pts[0].x.toFixed(1)}" y="${h - 8}" text-anchor="start" fill="var(--ink-muted)" font-size="10">${pts[0].date.slice(5)}</text>
      ${pts.length > 1 ? `<text x="${pts[pts.length - 1].x.toFixed(1)}" y="${h - 8}" text-anchor="end" fill="var(--ink-muted)" font-size="10">${pts[pts.length - 1].date.slice(5)}</text>` : ''}
    </svg>
  `;
}

function openFitnessCalendarModal(ctx, initialMonth = getCurrentMonthStr()) {
  let activeMonth = initialMonth;

  function renderCalendarBody(el, close) {
    const f = ctx.getState().fitness || { weeklyPlan: {}, logs: [], weights: [] };
    const todayStr = getTodayStr();
    const curMonthStr = getCurrentMonthStr();
    const cal = buildFitnessCalendarMonth(f, activeMonth, todayStr);
    const { stats } = cal;

    const statusBadge = {
      checked: '<span class="fit-cal-status checked">✓ 已打卡</span>',
      missed: '<span class="fit-cal-dot-inline missed" title="未记录"></span>',
      todayPending: '<span class="fit-cal-status today-pending">待完成</span>',
      upcoming: '<span class="fit-cal-dot-inline upcoming" title="待训练"></span>',
      rest: '',
    };

    el.innerHTML = `
      <div class="stack">
        <div class="row-between" style="flex-wrap:wrap;gap:10px;">
          <div class="row" style="gap:6px;">
            <button type="button" class="btn btn-secondary btn-xs" id="cal-prev-month">← 上月</button>
            <strong class="tabular" style="font-size:15px;min-width:96px;text-align:center;">${formatMonthLabel(activeMonth)}</strong>
            <button type="button" class="btn btn-secondary btn-xs" id="cal-next-month">下月 →</button>
            ${activeMonth !== curMonthStr ? '<button type="button" class="btn btn-ghost btn-xs" id="cal-cur-month">回到本月</button>' : ''}
          </div>
          <div class="row-wrap" style="gap:6px;">
            <span class="badge badge-success tabular">已打卡 ${stats.checkedDays} 天</span>
            <span class="badge tabular">未记录 ${stats.missedDays} 天</span>
            <span class="badge tabular">待训练 ${stats.upcomingDays} 天</span>
            <span class="badge tabular">休息日 ${stats.restDays} 天</span>
          </div>
        </div>

        <div class="fit-cal-legend small muted">
          <span><i class="fit-cal-dot checked"></i>已打卡</span>
          <span><i class="fit-cal-dot upcoming"></i>待训练</span>
          <span><i class="fit-cal-dot today"></i>今日待完成</span>
          <span><i class="fit-cal-dot missed"></i>未记录</span>
          <span><i class="fit-cal-dot rest"></i>休息日</span>
          <span style="margin-left:auto;">点击任意日期可直接记录或查看训练</span>
        </div>

        <div class="fit-cal-weekdays">
          ${['一', '二', '三', '四', '五', '六', '日'].map((d) => `<div>周${d}</div>`).join('')}
        </div>

        <div class="fit-cal-grid">
          ${Array.from({ length: cal.firstWeekdayOffset }, () => '<div class="fit-cal-cell is-empty"></div>').join('')}
          ${cal.days.map((d) => {
            const isToday = d.dateStr === todayStr;
            const visualStatus = isToday && d.status === 'missed' ? 'today-pending' : d.status;
            const badgeKey = isToday && d.status === 'missed' ? 'todayPending' : d.status;
            const brief = d.logs.length > 0
              ? `${d.logs[0].title || d.planLabel}${d.logs[0].durationMin ? ` · ${d.logs[0].durationMin}分` : ''}`
              : d.planLabel;
            return `
              <button type="button" class="fit-cal-cell is-${visualStatus} ${isToday ? 'is-today' : ''}" data-cal-date="${d.dateStr}">
                <div class="fit-cal-day-head">
                  <span class="tabular fit-cal-day-num">${d.dayNum}${isToday ? ' 今' : ''}</span>
                  ${statusBadge[badgeKey] || ''}
                </div>
                <div class="fit-cal-brief">${escapeHtml(brief)}</div>
                ${d.slots && d.slots.length ? `<div class="fit-cal-slots">${d.slots.map((s) => `${s.short}`).join(' / ')}</div>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    el.querySelector('#cal-prev-month').addEventListener('click', () => {
      activeMonth = shiftMonthStr(activeMonth, -1);
      renderCalendarBody(el, close);
    });
    el.querySelector('#cal-next-month').addEventListener('click', () => {
      activeMonth = shiftMonthStr(activeMonth, 1);
      renderCalendarBody(el, close);
    });
    el.querySelector('#cal-cur-month')?.addEventListener('click', () => {
      activeMonth = curMonthStr;
      renderCalendarBody(el, close);
    });
    el.querySelectorAll('[data-cal-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dateStr = btn.dataset.calDate;
        const dayObj = cal.days.find((x) => x.dateStr === dateStr);
        if (!dayObj) return;
        close();
        if (dayObj.logs.length > 0) {
          openWorkoutModal(ctx, dayObj.logs[0], false);
        } else {
          openWorkoutModal(ctx, {
            date: dateStr,
            title: dayObj.planType === 'rest' ? '' : dayObj.planLabel,
            type: dayObj.planType === 'rest' ? 'cardio' : dayObj.planType,
            durationMin: dayObj.planType === 'cardio' ? 30 : 45,
            feeling: 'good',
            notes: '',
            exercises: dayObj.planType === 'cardio'
              ? [{ id: uid('ex'), kind: 'cardio', name: dayObj.planLabel, durationMin: 30, distanceKm: 5 }]
              : [{ id: uid('ex'), kind: 'strength', name: '', sets: 4, reps: '10', weightKg: 0 }],
          }, true);
        }
      });
    });
  }

  ctx.openModal({
    title: '月度训练日历',
    maxWidth: 860,
    bodyHtml: '<div id="fit-cal-root"></div>',
    onMount(el, close) {
      renderCalendarBody(el.querySelector('#fit-cal-root'), close);
    },
  });
}

function openWorkoutModal(ctx, initial, isNewPrefill = false) {
  const isEditing = Boolean(initial && initial.id && !isNewPrefill);
  const log = initial || {
    date: getTodayStr(),
    title: '',
    type: 'strength',
    durationMin: 45,
    feeling: 'good',
    notes: '',
    exercises: [{ id: uid('ex'), kind: 'strength', name: '', sets: 4, reps: '10', weightKg: 0 }],
  };
  let rows = (log.exercises || []).map((x) => ({ ...x }));

  function renderRows(container) {
    container.innerHTML = rows.map((r, idx) => `
      <div class="exercise-row-editor" data-idx="${idx}">
        <select class="select select-sm" data-field="kind">
          <option value="strength" ${r.kind === 'strength' ? 'selected' : ''}>力量</option>
          <option value="cardio" ${r.kind === 'cardio' ? 'selected' : ''}>有氧</option>
        </select>
        <input type="text" class="input input-sm" data-field="name" value="${escapeHtml(r.name || '')}" placeholder="${r.kind === 'cardio' ? '跑步/骑行/划船' : '动作名（如卧推）'}" />
        ${r.kind === 'cardio' ? `
          <input type="number" class="input input-sm" data-field="durationMin" value="${r.durationMin ?? ''}" placeholder="时长(分)" min="0" />
          <input type="number" step="0.1" class="input input-sm" data-field="distanceKm" value="${r.distanceKm ?? ''}" placeholder="距离(km)" min="0" />
          <div class="small muted" style="text-align:center;">有氧项</div>
        ` : `
          <input type="number" class="input input-sm" data-field="sets" value="${r.sets ?? ''}" placeholder="组数" min="0" />
          <input type="text" class="input input-sm" data-field="reps" value="${escapeHtml(r.reps ?? '')}" placeholder="次数" />
          <input type="number" step="0.5" class="input input-sm" data-field="weightKg" value="${r.weightKg ?? ''}" placeholder="kg" min="0" />
        `}
        <button type="button" class="icon-btn danger" data-remove-row="${idx}" style="width:26px;height:26px;">${icon('trash', 13)}</button>
      </div>
    `).join('');

    container.querySelectorAll('[data-field]').forEach((input) => {
      const field = input.dataset.field;
      if (field === 'kind') {
        input.addEventListener('change', (e) => {
          const idx = Number(e.target.closest('[data-idx]').dataset.idx);
          rows[idx] = e.target.value === 'cardio'
            ? { id: rows[idx].id || uid('ex'), kind: 'cardio', name: rows[idx].name || '', durationMin: 30, distanceKm: 5 }
            : { id: rows[idx].id || uid('ex'), kind: 'strength', name: rows[idx].name || '', sets: 4, reps: '10', weightKg: 0 };
          renderRows(container);
        });
      } else {
        input.addEventListener('input', (e) => {
          const idx = Number(e.target.closest('[data-idx]').dataset.idx);
          if (field === 'name' || field === 'reps') {
            rows[idx][field] = e.target.value;
          } else {
            rows[idx][field] = e.target.value === '' ? 0 : Number(e.target.value);
          }
        });
      }
    });

    container.querySelectorAll('[data-remove-row]').forEach((btn) => {
      btn.addEventListener('click', () => {
        rows.splice(Number(btn.dataset.removeRow), 1);
        renderRows(container);
      });
    });
  }

  ctx.openModal({
    title: isEditing ? '编辑训练日志' : '记录一次训练',
    maxWidth: 680,
    bodyHtml: `
      <form id="workout-form" class="stack">
        <div class="form-grid-3">
          <div class="field">
            <label class="field-label">训练标题</label>
            <input type="text" name="title" class="input" value="${escapeHtml(log.title || '')}" placeholder="例如：上肢力量训练" required />
          </div>
          <div class="field">
            <label class="field-label">日期</label>
            <input type="date" name="date" class="input" value="${escapeHtml(log.date || getTodayStr())}" required />
          </div>
          <div class="field">
            <label class="field-label">类型</label>
            <select name="type" class="select">
              <option value="strength" ${log.type === 'strength' ? 'selected' : ''}>力量训练</option>
              <option value="cardio" ${log.type === 'cardio' ? 'selected' : ''}>有氧运动</option>
              <option value="mixed" ${log.type === 'mixed' ? 'selected' : ''}>综合训练</option>
            </select>
          </div>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label class="field-label">总时长（分钟）</label>
            <input type="number" name="durationMin" class="input" min="1" value="${log.durationMin || 45}" />
          </div>
          <div class="field">
            <label class="field-label">锻炼时段（选填）</label>
            <select name="timeSlot" class="select">
              <option value="" ${!log.timeSlot ? 'selected' : ''}>不限时段</option>
              ${TIME_SLOTS.map((s) => `<option value="${s.key}" ${log.timeSlot === s.key ? 'selected' : ''}>${s.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label">训练体感</label>
            <select name="feeling" class="select">
              <option value="good" ${log.feeling === 'good' ? 'selected' : ''}>状态很好</option>
              <option value="normal" ${log.feeling === 'normal' ? 'selected' : ''}>正常完成</option>
              <option value="tired" ${log.feeling === 'tired' ? 'selected' : ''}>略微疲惫</option>
            </select>
          </div>
        </div>

        <div class="card-subtle stack-sm">
          <div class="row-between">
            <span class="field-label">动作 / 项目明细</span>
            <div class="row" style="gap:6px;">
              <button type="button" class="btn btn-secondary btn-xs" id="add-strength-row">+ 力量动作</button>
              <button type="button" class="btn btn-secondary btn-xs" id="add-cardio-row">+ 有氧项目</button>
            </div>
          </div>
          <div class="stack-sm" id="exercise-rows-box"></div>
        </div>

        <div class="field">
          <label class="field-label">备注 / 下次调整建议</label>
          <textarea name="notes" class="textarea" rows="2">${escapeHtml(log.notes || '')}</textarea>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>取消</button>
          <button type="submit" class="btn btn-primary">保存训练日志</button>
        </div>
      </form>
    `,
    onMount(el, close) {
      const box = el.querySelector('#exercise-rows-box');
      renderRows(box);
      el.querySelector('[data-close]').addEventListener('click', close);
      el.querySelector('#add-strength-row').addEventListener('click', () => {
        rows.push({ id: uid('ex'), kind: 'strength', name: '', sets: 4, reps: '10', weightKg: 0 });
        renderRows(box);
      });
      el.querySelector('#add-cardio-row').addEventListener('click', () => {
        rows.push({ id: uid('ex'), kind: 'cardio', name: '', durationMin: 30, distanceKm: 5 });
        renderRows(box);
      });

      el.querySelector('#workout-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const cleanRows = rows.filter((r) => (r.name || '').trim() || r.weightKg > 0 || r.distanceKm > 0);
        const payload = {
          date: String(fd.get('date') || getTodayStr()),
          title: String(fd.get('title') || '').trim(),
          type: fd.get('type'),
          timeSlot: String(fd.get('timeSlot') || ''),
          durationMin: Number(fd.get('durationMin')) || 0,
          feeling: fd.get('feeling'),
          notes: String(fd.get('notes') || '').trim(),
          exercises: cleanRows,
        };
        ctx.saveSection('fitness', (fit) => {
          if (isEditing) {
            const idx = fit.logs.findIndex((x) => x.id === log.id);
            if (idx >= 0) fit.logs[idx] = { ...fit.logs[idx], ...payload };
          } else {
            fit.logs.unshift({ id: uid('fl'), ...payload, createdAt: new Date().toISOString() });
          }
          return fit;
        });
        close();
        ctx.showToast('训练日志已保存', 'success');
        ctx.rerender();
      });
    },
  });
}
