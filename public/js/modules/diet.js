import { icon } from '../icons.js';
import {
  getTodayStr,
  shiftDateStr,
  formatChineseDate,
  uid,
  escapeHtml,
  clamp,
  debounce,
} from '../utils.js';

let selectedDate = getTodayStr();

const MEALS = [
  { key: 'breakfast', label: '早餐', emoji: '🌅' },
  { key: 'lunch', label: '午餐', emoji: '☀️' },
  { key: 'dinner', label: '晚餐', emoji: '🌙' },
  { key: 'snack', label: '加餐 / 饮品', emoji: '🍎' },
];

function emptyMeal() {
  return { planned: '', actual: '', checked: false, calories: null, protein: null };
}

function ensureDietDay(diet, dateStr) {
  if (!diet.days) diet.days = {};
  if (!diet.days[dateStr]) {
    diet.days[dateStr] = {
      waterCups: 0,
      meals: {
        breakfast: emptyMeal(),
        lunch: emptyMeal(),
        dinner: emptyMeal(),
        snack: emptyMeal(),
      },
    };
  }
  for (const m of MEALS) {
    if (!diet.days[dateStr].meals[m.key]) diet.days[dateStr].meals[m.key] = emptyMeal();
  }
  return diet.days[dateStr];
}

export function computeDietSummary(day = {}) {
  const meals = day.meals || {};
  const waterCups = Number(day.waterCups) || 0;
  const checkedCount = MEALS.filter((m) => meals[m.key]?.checked).length;

  let totalKcal = 0;
  let totalProtein = 0;
  let hasKcal = false;
  let hasProtein = false;
  for (const m of MEALS) {
    const meal = meals[m.key] || {};
    if (meal.calories !== null && meal.calories !== undefined && meal.calories !== '') {
      hasKcal = true;
      totalKcal += Number(meal.calories) || 0;
    }
    if (meal.protein !== null && meal.protein !== undefined && meal.protein !== '') {
      hasProtein = true;
      totalProtein += Number(meal.protein) || 0;
    }
  }
  return { waterCups, checkedCount, hasKcal, hasProtein, totalKcal, totalProtein };
}

export function applyRecipeToMealDay(dietData, dateStr, recipe, targetMealKey) {
  const target = ensureDietDay(dietData, dateStr);
  const key = targetMealKey || recipe.mealType || 'lunch';
  if (!target.meals[key]) target.meals[key] = emptyMeal();
  target.meals[key].planned = recipe.description ? `${recipe.name}（${recipe.description}）` : recipe.name;
  if (recipe.calories !== null && recipe.calories !== undefined && recipe.calories !== '') {
    target.meals[key].calories = Number(recipe.calories);
  }
  if (recipe.protein !== null && recipe.protein !== undefined && recipe.protein !== '') {
    target.meals[key].protein = Number(recipe.protein);
  }
  return target.meals[key];
}

function formatNutritionSummaryHtml({ hasKcal, hasProtein, totalKcal, totalProtein }) {
  if (hasKcal || hasProtein) {
    return `已选填营养小计：<strong class="tabular">${hasKcal ? `${Math.round(totalKcal)} kcal` : ''}</strong>${hasKcal && hasProtein ? ' · ' : ''}<strong class="tabular">${hasProtein ? `蛋白质 ${Math.round(totalProtein)} g` : ''}</strong>`;
  }
  return '以三餐规划和打卡为主；下方每餐的热量 / 蛋白质完全选填，不想算可以留空。';
}

export function renderDiet(root, ctx) {
  const state = ctx.getState();
  const diet = state.diet || { days: {}, recipes: [] };
  const recipes = diet.recipes || [];
  const waterGoal = Number(state.settings?.dailyWaterGoal) || 8;
  const isToday = selectedDate === getTodayStr();

  const day = diet.days?.[selectedDate] || {
    waterCups: 0,
    meals: {
      breakfast: emptyMeal(),
      lunch: emptyMeal(),
      dinner: emptyMeal(),
      snack: emptyMeal(),
    },
  };
  const summary = computeDietSummary(day);
  const { waterCups, checkedCount } = summary;

  ctx.setHeaderActions(
    `
      <div class="row" style="gap:4px;">
        <button type="button" class="btn btn-secondary btn-sm" id="diet-prev-btn">← 前一天</button>
        <input type="date" class="input input-sm" id="diet-date-picker" value="${selectedDate}" style="width:144px;" />
        <button type="button" class="btn btn-secondary btn-sm" id="diet-next-btn">后一天 →</button>
        ${!isToday ? '<button type="button" class="btn btn-ghost btn-sm" id="diet-today-btn">今天</button>' : ''}
      </div>
    `,
    (slot) => {
      slot.querySelector('#diet-prev-btn').addEventListener('click', () => {
        selectedDate = shiftDateStr(selectedDate, -1);
        ctx.rerender();
      });
      slot.querySelector('#diet-next-btn').addEventListener('click', () => {
        selectedDate = shiftDateStr(selectedDate, 1);
        ctx.rerender();
      });
      slot.querySelector('#diet-date-picker').addEventListener('change', (e) => {
        if (e.target.value) {
          selectedDate = e.target.value;
          ctx.rerender();
        }
      });
      slot.querySelector('#diet-today-btn')?.addEventListener('click', () => {
        selectedDate = getTodayStr();
        ctx.rerender();
      });
    },
  );

  const cupCountToRender = Math.max(waterGoal, waterCups);

  root.innerHTML = `
    <div class="section-grid-2">
      <section class="card stack-sm">
        <div class="row-between">
          <div>
            <h2 class="card-title">${icon('water', 17)} 每日饮水打卡</h2>
            <div class="small muted tabular">${formatChineseDate(selectedDate)} · 目标 ${waterGoal} 杯</div>
          </div>
          <div class="row" style="gap:6px;">
            <button type="button" class="btn btn-secondary btn-xs" id="water-minus-btn">−1</button>
            <strong class="tabular" style="font-size:17px;">${waterCups} / ${waterGoal}</strong>
            <button type="button" class="btn btn-primary btn-xs" id="water-plus-btn">+1 杯</button>
          </div>
        </div>
        <div class="water-cups-row" style="margin-top:4px;">
          ${Array.from({ length: cupCountToRender }, (_, i) => `
            <button type="button" class="water-cup-btn ${i < waterCups ? 'filled' : ''}" data-set-water="${i + 1}" title="设为 ${i + 1} 杯">
              ${icon('water', 14)}
            </button>
          `).join('')}
        </div>
        <div class="progress-track progress-track-sm" style="margin-top:6px;">
          <div class="progress-fill" style="width:${clamp(Math.round((waterCups / waterGoal) * 100), 0, 100)}%;background:#0284c7;"></div>
        </div>
      </section>

      <section class="card stack-sm" style="justify-content:center;">
        <div class="row-between">
          <div>
            <div class="kpi-label">饮食执行情况</div>
            <div class="kpi-value">${checkedCount} / 4 <span class="small muted" style="font-weight:500;">餐已按计划达标</span></div>
          </div>
          <span class="badge ${checkedCount === 4 ? 'badge-success' : 'badge-accent'}">${checkedCount === 4 ? '今日圆满' : '轻松记录'}</span>
        </div>
        <div class="small muted" id="diet-nutrition-summary" style="margin-top:4px;">
          ${formatNutritionSummaryHtml(summary)}
        </div>
      </section>
    </div>

    <div class="section-grid-2">
      ${MEALS.map((m) => {
        const meal = day.meals?.[m.key] || emptyMeal();
        return `
          <section class="meal-card ${meal.checked ? 'checked' : ''}" data-meal="${m.key}">
            <div class="row-between">
              <div class="row" style="gap:8px;">
                <span style="font-size:17px;">${m.emoji}</span>
                <strong style="font-size:15px;">${m.label}</strong>
              </div>
              <div class="row" style="gap:6px;">
                ${recipes.length > 0 ? `<button type="button" class="btn btn-ghost btn-xs" data-pick-recipe="${m.key}">从食谱填入</button>` : ''}
                <button type="button" class="btn ${meal.checked ? 'btn-primary' : 'btn-secondary'} btn-xs" data-toggle-meal="${m.key}">
                  ${meal.checked ? `${icon('check', 12)} 已达标` : '标记达标'}
                </button>
              </div>
            </div>

            <div class="field">
              <label class="small muted">计划吃什么</label>
              <input type="text" class="input input-sm" data-meal-field="planned" data-meal-key="${m.key}" value="${escapeHtml(meal.planned || '')}" placeholder="提前安排更轻松…" />
            </div>

            <div class="field">
              <label class="small muted">实际吃了什么</label>
              <input type="text" class="input input-sm" data-meal-field="actual" data-meal-key="${m.key}" value="${escapeHtml(meal.actual || '')}" placeholder="随手记一下实际内容…" />
            </div>

            <div class="meal-optional-row">
              <div class="field">
                <label class="small muted">热量 kcal（选填）</label>
                <input type="number" min="0" class="input input-sm" data-meal-field="calories" data-meal-key="${m.key}" value="${meal.calories ?? ''}" placeholder="可留空" />
              </div>
              <div class="field">
                <label class="small muted">蛋白质 g（选填）</label>
                <input type="number" min="0" class="input input-sm" data-meal-field="protein" data-meal-key="${m.key}" value="${meal.protein ?? ''}" placeholder="可留空" />
              </div>
            </div>
          </section>
        `;
      }).join('')}
    </div>

    <section class="card stack">
      <div class="row-between">
        <div>
          <h2 class="card-title">常吃食谱备忘库（${recipes.length}）</h2>
          <div class="card-subtitle">保存常吃的搭配，一键填入当天对应餐次</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="diet-new-recipe-btn">${icon('plus', 13)} 新增食谱</button>
      </div>
      ${recipes.length === 0
        ? '<div class="empty-state">还没有常吃食谱，点击「新增食谱」记下你喜欢的快手搭配吧。</div>'
        : `
          <div class="section-grid-3">
            ${recipes.map((rc) => {
              const mealMeta = MEALS.find((x) => x.key === rc.mealType) || MEALS[1];
              return `
                <div class="card-subtle stack-sm">
                  <div class="row-between">
                    <span class="badge">${mealMeta.emoji} ${mealMeta.label}</span>
                    <div class="row" style="gap:2px;">
                      <button type="button" class="icon-btn" data-edit-recipe="${escapeHtml(rc.id)}" style="width:24px;height:24px;">${icon('edit', 13)}</button>
                      <button type="button" class="icon-btn danger" data-del-recipe="${escapeHtml(rc.id)}" style="width:24px;height:24px;">${icon('trash', 13)}</button>
                    </div>
                  </div>
                  <div style="font-weight:700;font-size:14px;">${escapeHtml(rc.name)}</div>
                  ${rc.description ? `<div class="small muted">${escapeHtml(rc.description)}</div>` : ''}
                  ${(rc.calories || rc.protein) ? `<div class="small tabular muted">${rc.calories ? `${rc.calories} kcal` : ''}${rc.calories && rc.protein ? ' · ' : ''}${rc.protein ? `蛋白质 ${rc.protein}g` : ''}</div>` : ''}
                  <button type="button" class="btn btn-secondary btn-xs" data-apply-recipe="${escapeHtml(rc.id)}" style="margin-top:4px;">填入 ${selectedDate.slice(5)} ${mealMeta.label}</button>
                </div>
              `;
            }).join('')}
          </div>
        `}
    </section>
  `;

  // Water buttons
  root.querySelector('#water-minus-btn').addEventListener('click', () => {
    ctx.saveSection('diet', (d) => {
      const target = ensureDietDay(d, selectedDate);
      target.waterCups = Math.max(0, (Number(target.waterCups) || 0) - 1);
      return d;
    });
    ctx.rerender();
  });
  root.querySelector('#water-plus-btn').addEventListener('click', () => {
    ctx.saveSection('diet', (d) => {
      const target = ensureDietDay(d, selectedDate);
      target.waterCups = (Number(target.waterCups) || 0) + 1;
      return d;
    });
    ctx.rerender();
  });
  root.querySelectorAll('[data-set-water]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.setWater);
      ctx.saveSection('diet', (d) => {
        const target = ensureDietDay(d, selectedDate);
        target.waterCups = target.waterCups === val ? val - 1 : val;
        return d;
      });
      ctx.rerender();
    });
  });

  // Meal check-off
  root.querySelectorAll('[data-toggle-meal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.toggleMeal;
      ctx.saveSection('diet', (d) => {
        const target = ensureDietDay(d, selectedDate);
        target.meals[key].checked = !target.meals[key].checked;
        return d;
      });
      ctx.rerender();
    });
  });

  // Inline meal field batch auto-save (prevents losing edits when typing across fields within 350ms)
  const pendingMealEdits = new Map();
  const flushPendingMealEdits = debounce(() => {
    if (pendingMealEdits.size === 0) return;
    const edits = [...pendingMealEdits.values()];
    pendingMealEdits.clear();
    ctx.saveSection(
      'diet',
      (d) => {
        const target = ensureDietDay(d, selectedDate);
        for (const edit of edits) {
          if (edit.field === 'calories' || edit.field === 'protein') {
            target.meals[edit.mealKey][edit.field] = edit.rawVal === '' ? null : Number(edit.rawVal);
          } else {
            target.meals[edit.mealKey][edit.field] = edit.rawVal;
          }
        }
        return d;
      },
      { silent: true },
    );
  }, 350);

  const updateLiveNutritionSummary = () => {
    const el = root.querySelector('#diet-nutrition-summary');
    if (!el) return;
    const draftDay = { waterCups, meals: {} };
    for (const m of MEALS) {
      const kcalInput = root.querySelector(`[data-meal-key="${m.key}"][data-meal-field="calories"]`);
      const protInput = root.querySelector(`[data-meal-key="${m.key}"][data-meal-field="protein"]`);
      draftDay.meals[m.key] = {
        checked: Boolean(day.meals?.[m.key]?.checked),
        calories: kcalInput && kcalInput.value !== '' ? Number(kcalInput.value) : null,
        protein: protInput && protInput.value !== '' ? Number(protInput.value) : null,
      };
    }
    el.innerHTML = formatNutritionSummaryHtml(computeDietSummary(draftDay));
  };

  root.querySelectorAll('[data-meal-field]').forEach((input) => {
    input.addEventListener('input', () => {
      const mealKey = input.dataset.mealKey;
      const field = input.dataset.mealField;
      pendingMealEdits.set(`${mealKey}:${field}`, { mealKey, field, rawVal: input.value });
      if (field === 'calories' || field === 'protein') {
        updateLiveNutritionSummary();
      }
      flushPendingMealEdits();
    });
  });

  // Apply recipe directly from card
  root.querySelectorAll('[data-apply-recipe]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rc = recipes.find((x) => x.id === btn.dataset.applyRecipe);
      if (!rc) return;
      ctx.saveSection('diet', (d) => {
        applyRecipeToMealDay(d, selectedDate, rc, rc.mealType || 'lunch');
        return d;
      });
      ctx.showToast(`已填入「${rc.name}」`, 'success');
      ctx.rerender();
    });
  });

  // Pick recipe modal from meal card
  root.querySelectorAll('[data-pick-recipe]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mealKey = btn.dataset.pickRecipe;
      ctx.openModal({
        title: `选择食谱填入${MEALS.find((x) => x.key === mealKey)?.label || ''}`,
        maxWidth: 480,
        bodyHtml: `
          <div class="stack-sm">
            ${recipes.map((rc) => `
              <button type="button" class="card-subtle" style="text-align:left;cursor:pointer;" data-choose-rc="${escapeHtml(rc.id)}">
                <div style="font-weight:700;">${escapeHtml(rc.name)}</div>
                <div class="small muted">${escapeHtml(rc.description || '')}</div>
              </button>
            `).join('')}
          </div>
        `,
        onMount(el, close) {
          el.querySelectorAll('[data-choose-rc]').forEach((rb) => {
            rb.addEventListener('click', () => {
              const rc = recipes.find((x) => x.id === rb.dataset.chooseRc);
              if (rc) {
                ctx.saveSection('diet', (d) => {
                  applyRecipeToMealDay(d, selectedDate, rc, mealKey);
                  return d;
                });
                close();
                ctx.rerender();
              }
            });
          });
        },
      });
    });
  });

  // Recipe CRUD
  root.querySelector('#diet-new-recipe-btn').addEventListener('click', () => openRecipeModal(ctx, null));
  root.querySelectorAll('[data-edit-recipe]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rc = recipes.find((x) => x.id === btn.dataset.editRecipe);
      if (rc) openRecipeModal(ctx, rc);
    });
  });
  root.querySelectorAll('[data-del-recipe]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await ctx.confirmDialog({
        title: '删除食谱',
        message: '确定删除这条常吃食谱吗？',
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      const id = btn.dataset.delRecipe;
      ctx.saveSection('diet', (d) => {
        d.recipes = d.recipes.filter((x) => x.id !== id);
        return d;
      });
      ctx.rerender();
    });
  });
}

function openRecipeModal(ctx, existing) {
  const rc = existing || { name: '', mealType: 'lunch', description: '', calories: '', protein: '' };
  ctx.openModal({
    title: existing ? '编辑常吃食谱' : '新增常吃食谱',
    maxWidth: 480,
    bodyHtml: `
      <form id="recipe-form" class="stack">
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label">食谱名称</label>
            <input type="text" name="name" class="input" value="${escapeHtml(rc.name)}" placeholder="例如：番茄鸡蛋牛肉面" required />
          </div>
          <div class="field">
            <label class="field-label">适用餐次</label>
            <select name="mealType" class="select">
              ${MEALS.map((m) => `<option value="${m.key}" ${rc.mealType === m.key ? 'selected' : ''}>${m.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label class="field-label">食材与简短做法</label>
          <textarea name="description" class="textarea" rows="3">${escapeHtml(rc.description || '')}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label">参考热量 kcal（选填）</label>
            <input type="number" min="0" name="calories" class="input" value="${rc.calories ?? ''}" />
          </div>
          <div class="field">
            <label class="field-label">参考蛋白质 g（选填）</label>
            <input type="number" min="0" name="protein" class="input" value="${rc.protein ?? ''}" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>取消</button>
          <button type="submit" class="btn btn-primary">保存食谱</button>
        </div>
      </form>
    `,
    onMount(el, close) {
      el.querySelector('[data-close]').addEventListener('click', close);
      el.querySelector('#recipe-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const name = String(fd.get('name') || '').trim();
        if (!name) return;
        const payload = {
          name,
          mealType: fd.get('mealType'),
          description: String(fd.get('description') || '').trim(),
          calories: fd.get('calories') === '' ? null : Number(fd.get('calories')),
          protein: fd.get('protein') === '' ? null : Number(fd.get('protein')),
        };
        ctx.saveSection('diet', (d) => {
          if (existing) {
            const idx = d.recipes.findIndex((x) => x.id === existing.id);
            if (idx >= 0) d.recipes[idx] = { ...d.recipes[idx], ...payload };
          } else {
            d.recipes.unshift({ id: uid('rc'), ...payload, createdAt: new Date().toISOString() });
          }
          return d;
        });
        close();
        ctx.showToast('食谱已保存', 'success');
        ctx.rerender();
      });
    },
  });
}
