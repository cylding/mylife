import { cloneDeep, getTodayStr, shiftDateStr, pad2 } from './utils.js';

const NATIVE_ROOT_DIR = 'mylife';
const NATIVE_DATA_PATH = 'mylife/mylife-data.json';
const NATIVE_BACKUPS_DIR = 'mylife/backups';
const MAX_AUTO_BACKUPS = 30;
const FALLBACK_STORAGE_KEY = 'mylife_native_fallback_v1';
const FALLBACK_BACKUPS_KEY = 'mylife_native_backups_v1';
const ALLOWED_SECTIONS = ['memos', 'today', 'fitness', 'diet', 'finance', 'settings'];

let state = null;
let saveStatus = 'idle'; // 'idle' | 'saving' | 'saved' | 'error'
let lastSavedAt = null;
let connectionLost = false;
const listeners = new Set();
let pendingSaves = 0;

function notify(meta = { reason: 'state' }) {
  for (const fn of listeners) {
    try {
      fn({ state, saveStatus, lastSavedAt, connectionLost, meta });
    } catch (err) {
      console.error('Store listener error:', err);
    }
  }
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function getLocalTimestampStr(date = new Date()) {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function byteLengthOf(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

function emptySlots() {
  return { morning: '', noon: '', evening: '' };
}

function createDefaultWeeklyPlan() {
  return {
    '1': { label: '上肢力量', type: 'strength', note: '胸 / 背 / 肩基础动作', slots: emptySlots() },
    '2': { label: '有氧 / 核心', type: 'cardio', note: '慢跑或快走 30 分钟', slots: emptySlots() },
    '3': { label: '下肢力量', type: 'strength', note: '蹲 / 臀 / 腿稳定性训练', slots: emptySlots() },
    '4': { label: '休息 / 拉伸', type: 'rest', note: '放松筋膜、散步恢复', slots: emptySlots() },
    '5': { label: '推拉综合', type: 'strength', note: '复合动作巩固容量', slots: emptySlots() },
    '6': { label: '户外运动', type: 'cardio', note: '户外跑、骑行或球类', slots: emptySlots() },
    '0': { label: '休息恢复', type: 'rest', note: '充分睡眠与补水', slots: emptySlots() },
  };
}

function createDefaultSettings() {
  return {
    theme: 'light',
    dailyWaterGoal: 8,
    monthlyExpenseBudget: 3000,
    expenseCategories: [
      '餐饮',
      '交通',
      '日用',
      '学习',
      '健身饮食',
      '数码软件',
      '社交娱乐',
      '居住水电',
      '医疗健康',
      '其他',
    ],
    paymentMethods: ['微信支付', '支付宝', '银行卡', '信用卡', '现金'],
  };
}

function createDefaultData() {
  const now = new Date().toISOString();
  return {
    meta: { version: '1.0.0', createdAt: now, updatedAt: now },
    memos: [],
    today: { days: {} },
    fitness: { weeklyPlan: createDefaultWeeklyPlan(), logs: [], weights: [] },
    diet: { days: {}, recipes: [] },
    finance: { expenses: [] },
    settings: createDefaultSettings(),
  };
}

function createDemoData() {
  const now = new Date().toISOString();
  const today = getTodayStr();
  const yesterday = shiftDateStr(today, -1);
  const dayMinus2 = shiftDateStr(today, -2);
  const dayMinus4 = shiftDateStr(today, -4);
  const dayMinus7 = shiftDateStr(today, -7);
  const dayMinus10 = shiftDateStr(today, -10);

  return {
    meta: { version: '1.0.0', createdAt: now, updatedAt: now },
    memos: [
      { id: 'memo_d1', text: '周五前把周度复盘清单整理好，顺便检查备份目录空间。', pinned: true, archived: false, createdAt: now, updatedAt: now },
      { id: 'memo_d2', text: '下次买咖啡豆试试中深烘拼配，做冷萃应该不错。', pinned: false, archived: false, createdAt: now, updatedAt: now },
      { id: 'memo_d3', text: '周末抽空整理一下书桌和常用电子设备充电线。', pinned: false, archived: false, createdAt: now, updatedAt: now },
    ],
    today: {
      days: {
        [yesterday]: {
          tasks: [
            { id: 't_y1', title: '整理本周工作与生活待办清单', period: 'afternoon', isFocus: true, priority: 'high', done: true, note: '已完成梳理', createdAt: now },
            { id: 't_y2', title: '采购下周高蛋白早餐食材', period: 'evening', isFocus: false, priority: 'medium', done: false, note: '昨天收尾晚了，顺延到今天', createdAt: now },
          ],
          reflection: '上午专注度不错，下午记得给核心事项留整块时间。',
        },
        [today]: {
          tasks: [
            { id: 't_t1', title: '完成本周重点工作方案梳理', period: 'morning', isFocus: true, priority: 'high', done: false, note: '重点补充执行时间表与关键节点', createdAt: now },
            { id: 't_t2', title: '核对本周日常支出并更新预算进度', period: 'afternoon', isFocus: true, priority: 'high', done: true, note: '已完成记录', createdAt: now },
            { id: 't_t3', title: '安排下周三餐与常吃食谱搭配', period: 'afternoon', isFocus: false, priority: 'medium', done: false, note: '', createdAt: now },
            { id: 't_t4', title: '傍晚力量训练 45 分钟 + 拉伸', period: 'evening', isFocus: false, priority: 'medium', done: false, note: '', createdAt: now },
          ],
          reflection: '',
        },
      },
    },
    fitness: {
      weeklyPlan: createDefaultWeeklyPlan(),
      logs: [
        {
          id: 'fl_1',
          date: dayMinus2,
          title: '上肢力量训练',
          type: 'strength',
          durationMin: 50,
          feeling: 'good',
          notes: '状态很好，卧推控制节奏稳。',
          exercises: [
            { id: 'ex_1', kind: 'strength', name: '哑铃卧推', sets: 4, reps: '10', weightKg: 24 },
            { id: 'ex_2', kind: 'strength', name: '高位下拉', sets: 4, reps: '12', weightKg: 45 },
            { id: 'ex_3', kind: 'strength', name: '哑铃侧平举', sets: 3, reps: '15', weightKg: 8 },
          ],
          createdAt: now,
        },
        {
          id: 'fl_2',
          date: dayMinus4,
          title: '户外慢跑有氧',
          type: 'cardio',
          durationMin: 32,
          feeling: 'normal',
          notes: '微风凉爽，心率维持在舒适区。',
          exercises: [{ id: 'ex_4', kind: 'cardio', name: '轻松慢跑', durationMin: 32, distanceKm: 5.1 }],
          createdAt: now,
        },
      ],
      weights: [
        { id: 'w_1', date: dayMinus10, weightKg: 71.8, note: '' },
        { id: 'w_2', date: dayMinus7, weightKg: 71.4, note: '' },
        { id: 'w_3', date: dayMinus4, weightKg: 71.1, note: '控碳两天' },
        { id: 'w_4', date: yesterday, weightKg: 70.7, note: '晨起空腹' },
      ],
    },
    diet: {
      days: {
        [today]: {
          waterCups: 4,
          meals: {
            breakfast: { planned: '全麦吐司2片 + 煎蛋2个 + 黑咖啡', actual: '全麦吐司2片 + 煎蛋2个 + 美式', checked: true, calories: 420, protein: 22 },
            lunch: { planned: '鸡胸肉杂粮饭 + 清炒西兰花', actual: '', checked: false, calories: null, protein: null },
            dinner: { planned: '番茄牛肉豆腐汤 + 少许米饭', actual: '', checked: false, calories: null, protein: null },
            snack: { planned: '无糖酸奶 + 一小把坚果', actual: '', checked: false, calories: null, protein: null },
          },
        },
      },
      recipes: [
        { id: 'rc_1', name: '高蛋白快手早餐盘', mealType: 'breakfast', description: '全麦吐司 + 2个水煮蛋/煎蛋 + 半根黄瓜 + 黑咖啡', calories: 410, protein: 22, createdAt: now },
        { id: 'rc_2', name: '香煎鸡胸肉糙米碗', mealType: 'lunch', description: '鸡胸肉150g + 糙米饭1拳 + 西兰花与圣女果', calories: 560, protein: 42, createdAt: now },
        { id: 'rc_3', name: '番茄嫩豆腐牛肉汤', mealType: 'dinner', description: '番茄2个炒出汁 + 瘦牛肉120g + 嫩豆腐半盒，少油少盐', calories: 380, protein: 34, createdAt: now },
      ],
    },
    finance: {
      expenses: [
        { id: 'exp_1', date: today, amount: 32.5, category: '餐饮', paymentMethod: '微信支付', note: '工作日午餐轻食', createdAt: now },
        { id: 'exp_2', date: today, amount: 16, category: '餐饮', paymentMethod: '支付宝', note: '冰美式', createdAt: now },
        { id: 'exp_3', date: yesterday, amount: 68, category: '健身饮食', paymentMethod: '微信支付', note: '鸡胸肉、牛肉和蔬菜采购', createdAt: now },
        { id: 'exp_4', date: yesterday, amount: 12, category: '交通', paymentMethod: '支付宝', note: '地铁通勤', createdAt: now },
        { id: 'exp_5', date: dayMinus2, amount: 89, category: '学习', paymentMethod: '信用卡', note: '产品设计参考书', createdAt: now },
        { id: 'exp_6', date: dayMinus4, amount: 145, category: '日用', paymentMethod: '微信支付', note: '生活纸品与洗护补充', createdAt: now },
      ],
    },
    settings: createDefaultSettings(),
  };
}

function normalizeSettings(rawSettings) {
  const defaults = createDefaultSettings();
  if (!isPlainObject(rawSettings)) return defaults;
  return {
    theme: rawSettings.theme === 'dark' ? 'dark' : defaults.theme,
    dailyWaterGoal:
      Number.isFinite(Number(rawSettings.dailyWaterGoal)) && Number(rawSettings.dailyWaterGoal) >= 1
        ? Number(rawSettings.dailyWaterGoal)
        : defaults.dailyWaterGoal,
    monthlyExpenseBudget:
      Number.isFinite(Number(rawSettings.monthlyExpenseBudget)) && Number(rawSettings.monthlyExpenseBudget) >= 0
        ? Number(rawSettings.monthlyExpenseBudget)
        : defaults.monthlyExpenseBudget,
    expenseCategories:
      Array.isArray(rawSettings.expenseCategories) && rawSettings.expenseCategories.length > 0
        ? rawSettings.expenseCategories
        : defaults.expenseCategories,
    paymentMethods:
      Array.isArray(rawSettings.paymentMethods) && rawSettings.paymentMethods.length > 0
        ? rawSettings.paymentMethods
        : defaults.paymentMethods,
  };
}

function normalizeData(raw) {
  const base = createDefaultData();
  if (!isPlainObject(raw)) return base;

  if (isPlainObject(raw.meta)) {
    base.meta = { ...base.meta, ...raw.meta };
  }
  if (Array.isArray(raw.memos)) {
    base.memos = raw.memos;
  }
  if (isPlainObject(raw.today)) {
    base.today = { days: isPlainObject(raw.today.days) ? raw.today.days : {} };
  }
  if (isPlainObject(raw.fitness)) {
    const defaultPlan = createDefaultWeeklyPlan();
    const mergedPlan = { ...defaultPlan };
    if (isPlainObject(raw.fitness.weeklyPlan)) {
      for (const [k, v] of Object.entries(raw.fitness.weeklyPlan)) {
        if (isPlainObject(v)) {
          const rawSlots = isPlainObject(v.slots) ? v.slots : {};
          mergedPlan[k] = {
            ...(defaultPlan[k] || {}),
            ...v,
            slots: {
              morning: typeof rawSlots.morning === 'string' ? rawSlots.morning : '',
              noon: typeof rawSlots.noon === 'string' ? rawSlots.noon : '',
              evening: typeof rawSlots.evening === 'string' ? rawSlots.evening : '',
            },
          };
        }
      }
    }
    base.fitness = {
      weeklyPlan: mergedPlan,
      logs: Array.isArray(raw.fitness.logs) ? raw.fitness.logs : [],
      weights: Array.isArray(raw.fitness.weights) ? raw.fitness.weights : [],
    };
  }
  if (isPlainObject(raw.diet)) {
    base.diet = {
      days: isPlainObject(raw.diet.days) ? raw.diet.days : {},
      recipes: Array.isArray(raw.diet.recipes) ? raw.diet.recipes : [],
    };
  }
  if (isPlainObject(raw.finance)) {
    base.finance = {
      expenses: Array.isArray(raw.finance.expenses) ? raw.finance.expenses : [],
    };
  }
  if (isPlainObject(raw.settings)) {
    base.settings = normalizeSettings(raw.settings);
  }
  return base;
}

function classifyBackupKind(filename) {
  if (filename.startsWith('auto-')) return '每日自动备份';
  if (filename.startsWith('pre-restore-')) return '恢复前快照';
  if (filename.startsWith('pre-reset-')) return '重置前快照';
  if (filename.startsWith('corrupt-')) return '损坏兜底备份';
  return '快照备份';
}

function isSafeBackupFilename(filename) {
  if (typeof filename !== 'string' || !filename.endsWith('.json')) return false;
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) return false;
  return /^[A-Za-z0-9._-]+\.json$/.test(filename);
}

// ==================== Platform Detection & Native Driver ====================

export function isNativeApp() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

function getNativeFs() {
  const fsPlugin = globalThis.Capacitor?.Plugins?.Filesystem;
  if (fsPlugin && typeof fsPlugin.readFile === 'function' && typeof fsPlugin.writeFile === 'function') {
    return fsPlugin;
  }
  return null;
}

function getNativeShare() {
  const sharePlugin = globalThis.Capacitor?.Plugins?.Share;
  if (sharePlugin && typeof sharePlugin.share === 'function') {
    return sharePlugin;
  }
  return null;
}

function getFallbackBackupsMap() {
  try {
    const raw = globalThis.localStorage?.getItem(FALLBACK_BACKUPS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function saveFallbackBackupsMap(map) {
  try {
    globalThis.localStorage?.setItem(FALLBACK_BACKUPS_KEY, JSON.stringify(map));
  } catch (_) {
    // ignore quota errors in fallback
  }
}

async function ensureNativeDirs(fs) {
  if (!fs || typeof fs.mkdir !== 'function') return;
  for (const dir of [NATIVE_ROOT_DIR, NATIVE_BACKUPS_DIR]) {
    try {
      await fs.mkdir({ path: dir, directory: 'DATA', recursive: true });
    } catch (_) {
      // directory may already exist
    }
  }
}

async function writeNativeBackup(fs, filename, contentStr) {
  if (fs) {
    await ensureNativeDirs(fs);
    await fs.writeFile({
      path: `${NATIVE_BACKUPS_DIR}/${filename}`,
      data: contentStr,
      directory: 'DATA',
      encoding: 'utf8',
      recursive: true,
    });
    return;
  }
  const map = getFallbackBackupsMap();
  map[filename] = { data: contentStr, mtime: new Date().toISOString() };
  saveFallbackBackupsMap(map);
}

async function listNativeBackupFiles(fs) {
  if (fs && typeof fs.readdir === 'function') {
    await ensureNativeDirs(fs);
    try {
      const res = await fs.readdir({ path: NATIVE_BACKUPS_DIR, directory: 'DATA' });
      const files = Array.isArray(res?.files) ? res.files : [];
      return files
        .map((entry) => {
          if (typeof entry === 'string') {
            return { filename: entry, sizeBytes: 0, mtime: null };
          }
          const mtimeVal = entry.mtime
            ? new Date(Number.isFinite(Number(entry.mtime)) ? Number(entry.mtime) : entry.mtime).toISOString()
            : null;
          return {
            filename: entry.name || '',
            sizeBytes: Number(entry.size) || 0,
            mtime: mtimeVal,
          };
        })
        .filter((b) => isSafeBackupFilename(b.filename))
        .map((b) => ({ ...b, kind: classifyBackupKind(b.filename) }))
        .sort((a, b) => (a.filename < b.filename ? 1 : -1));
    } catch (_) {
      return [];
    }
  }
  const map = getFallbackBackupsMap();
  return Object.entries(map)
    .filter(([name]) => isSafeBackupFilename(name))
    .map(([filename, meta]) => ({
      filename,
      sizeBytes: byteLengthOf(meta?.data || ''),
      mtime: meta?.mtime || null,
      kind: classifyBackupKind(filename),
    }))
    .sort((a, b) => (a.filename < b.filename ? 1 : -1));
}

async function pruneNativeAutoBackups(fs) {
  const list = await listNativeBackupFiles(fs);
  const autoFiles = list.filter((b) => /^auto-\d{4}-\d{2}-\d{2}\.json$/.test(b.filename));
  const toDelete = autoFiles.slice(MAX_AUTO_BACKUPS);
  if (toDelete.length === 0) return;

  if (fs && typeof fs.deleteFile === 'function') {
    for (const item of toDelete) {
      try {
        await fs.deleteFile({ path: `${NATIVE_BACKUPS_DIR}/${item.filename}`, directory: 'DATA' });
      } catch (_) {
        // ignore deletion failure
      }
    }
  } else {
    const map = getFallbackBackupsMap();
    for (const item of toDelete) delete map[item.filename];
    saveFallbackBackupsMap(map);
  }
}

async function readNativeRawData(fs) {
  if (fs) {
    try {
      const res = await fs.readFile({ path: NATIVE_DATA_PATH, directory: 'DATA', encoding: 'utf8' });
      return typeof res?.data === 'string' ? res.data : null;
    } catch (_) {
      return null;
    }
  }
  try {
    return globalThis.localStorage?.getItem(FALLBACK_STORAGE_KEY) || null;
  } catch (_) {
    return null;
  }
}

async function writeNativeData(fs, dataObj, { createAutoBackup = true } = {}) {
  const now = new Date().toISOString();
  const normalized = normalizeData({
    ...dataObj,
    meta: { ...(dataObj?.meta || {}), version: '1.0.0', updatedAt: now },
  });
  const serialized = JSON.stringify(normalized, null, 2);

  if (fs) {
    await ensureNativeDirs(fs);
    await fs.writeFile({
      path: NATIVE_DATA_PATH,
      data: serialized,
      directory: 'DATA',
      encoding: 'utf8',
      recursive: true,
    });
  } else {
    globalThis.localStorage?.setItem(FALLBACK_STORAGE_KEY, serialized);
  }

  if (createAutoBackup) {
    const autoName = `auto-${getTodayStr()}.json`;
    const existing = await listNativeBackupFiles(fs);
    if (!existing.some((b) => b.filename === autoName)) {
      await writeNativeBackup(fs, autoName, serialized);
      await pruneNativeAutoBackups(fs);
    }
  }

  return { data: normalized, updatedAt: now, serialized };
}

async function createNativeSafetyBackup(fs, prefix) {
  const raw = await readNativeRawData(fs);
  const content = raw || JSON.stringify(state || createDefaultData(), null, 2);
  const existing = new Set((await listNativeBackupFiles(fs)).map((b) => b.filename));
  const base = `${prefix}-${getLocalTimestampStr()}`;
  let filename = `${base}.json`;
  let seq = 2;
  while (existing.has(filename)) {
    filename = `${base}-${seq}.json`;
    seq += 1;
  }
  await writeNativeBackup(fs, filename, content);
  return filename;
}

function triggerBrowserDownload(filename, contentStr) {
  const blob = new Blob([contentStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ==================== Public Store API ====================

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

export function getSaveMeta() {
  return { saveStatus, lastSavedAt, connectionLost };
}

export function applyThemeFromState() {
  const theme = state?.settings?.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  if (typeof document.querySelector === 'function') {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && typeof metaTheme.setAttribute === 'function') {
      metaTheme.setAttribute('content', theme === 'dark' ? '#09131c' : '#f1f5f3');
    }
  }
}

export async function loadInitialData() {
  if (isNativeApp()) {
    const fs = getNativeFs();
    const raw = await readNativeRawData(fs);
    if (raw) {
      try {
        state = normalizeData(JSON.parse(raw));
      } catch (_) {
        await writeNativeBackup(fs, `corrupt-${getLocalTimestampStr()}.json`, raw);
        const saved = await writeNativeData(fs, createDefaultData(), { createAutoBackup: true });
        state = saved.data;
      }
    } else {
      const saved = await writeNativeData(fs, createDefaultData(), { createAutoBackup: true });
      state = saved.data;
    }
    lastSavedAt = state?.meta?.updatedAt || new Date().toISOString();
    saveStatus = 'saved';
    connectionLost = false;
    applyThemeFromState();
    notify({ reason: 'load' });
    return state;
  }

  const res = await fetch('/api/data', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`读取本地数据失败 (${res.status})`);
  }
  state = await res.json();
  lastSavedAt = state?.meta?.updatedAt || new Date().toISOString();
  saveStatus = 'saved';
  connectionLost = false;
  applyThemeFromState();
  notify({ reason: 'load' });
  return state;
}

export async function saveSection(key, updaterFn, { silent = false } = {}) {
  if (!state) return;
  const draft = cloneDeep(state[key]);
  const nextVal = updaterFn(draft);
  const finalVal = nextVal === undefined ? draft : nextVal;

  state = {
    ...state,
    [key]: finalVal,
  };
  if (key === 'settings') {
    applyThemeFromState();
  }

  pendingSaves += 1;
  saveStatus = 'saving';
  notify({ reason: silent ? 'save-silent' : 'section', key });

  if (isNativeApp()) {
    try {
      const fs = getNativeFs();
      const saved = await writeNativeData(fs, state, { createAutoBackup: true });
      pendingSaves = Math.max(0, pendingSaves - 1);
      lastSavedAt = saved.updatedAt;
      state.meta = { ...(state.meta || {}), updatedAt: lastSavedAt };
      connectionLost = false;
      if (pendingSaves === 0) saveStatus = 'saved';
      notify({ reason: 'saved', key });
      return { ok: true };
    } catch (err) {
      pendingSaves = Math.max(0, pendingSaves - 1);
      saveStatus = 'error';
      connectionLost = true;
      notify({ reason: 'error', key, error: err.message });
      return { ok: false, error: err.message };
    }
  }

  try {
    const res = await fetch(`/api/section/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(finalVal),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `保存失败 (${res.status})`);
    }
    pendingSaves = Math.max(0, pendingSaves - 1);
    lastSavedAt = data.updatedAt || new Date().toISOString();
    state.meta = { ...(state.meta || {}), updatedAt: lastSavedAt };
    connectionLost = false;
    if (pendingSaves === 0) {
      saveStatus = 'saved';
    }
    notify({ reason: 'saved', key });
    return { ok: true };
  } catch (err) {
    pendingSaves = Math.max(0, pendingSaves - 1);
    saveStatus = 'error';
    connectionLost = true;
    notify({ reason: 'error', key, error: err.message });
    return { ok: false, error: err.message };
  }
}

export function replaceAllData(newData) {
  state = newData;
  lastSavedAt = newData?.meta?.updatedAt || new Date().toISOString();
  saveStatus = 'saved';
  connectionLost = false;
  applyThemeFromState();
  notify({ reason: 'replace' });
}

export async function checkConnection() {
  if (isNativeApp()) {
    connectionLost = false;
    saveStatus = pendingSaves > 0 ? 'saving' : 'saved';
    notify({ reason: 'reconnect' });
    return true;
  }
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return false;
    connectionLost = false;
    saveStatus = pendingSaves > 0 ? 'saving' : 'saved';
    notify({ reason: 'reconnect' });
    return true;
  } catch (_) {
    connectionLost = true;
    saveStatus = 'error';
    notify({ reason: 'error' });
    return false;
  }
}

export async function getStorageMeta() {
  if (isNativeApp()) {
    const fs = getNativeFs();
    const raw = (await readNativeRawData(fs)) || JSON.stringify(state || createDefaultData(), null, 2);
    const backups = await listNativeBackupFiles(fs);
    return {
      isNative: true,
      dataFilePath: fs
        ? 'Android 应用私有存储/mylife/mylife-data.json'
        : '本地离线存储 (localStorage)',
      backupsDirPath: fs
        ? 'Android 应用私有存储/mylife/backups/'
        : '应用内置快照存储',
      fileSizeBytes: byteLengthOf(raw),
      updatedAt: state?.meta?.updatedAt || lastSavedAt || new Date().toISOString(),
      backups,
    };
  }
  const res = await fetch('/api/meta', { cache: 'no-store' });
  if (!res.ok) throw new Error(`读取存储信息失败 (${res.status})`);
  return res.json();
}

export async function exportBackupData() {
  const filename = `mylife-backup-${getTodayStr()}.json`;
  if (isNativeApp()) {
    const payload = JSON.stringify(state || createDefaultData(), null, 2);
    const fs = getNativeFs();
    const share = getNativeShare();
    if (fs && share) {
      await fs.writeFile({
        path: filename,
        data: payload,
        directory: 'CACHE',
        encoding: 'utf8',
      });
      const uriRes = typeof fs.getUri === 'function'
        ? await fs.getUri({ path: filename, directory: 'CACHE' })
        : { uri: filename };
      await share.share({
        title: 'MyLife 数据备份',
        text: `MyLife 本地数据备份（${getTodayStr()}）`,
        url: uriRes.uri,
        dialogTitle: '保存或分享 MyLife 备份文件',
      });
      return { ok: true, filename, shared: true };
    }
    triggerBrowserDownload(filename, payload);
    return { ok: true, filename, shared: false };
  }

  const a = document.createElement('a');
  a.href = '/api/export';
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { ok: true, filename, shared: false };
}

export async function importBackupData(parsed) {
  if (!isPlainObject(parsed) || !ALLOWED_SECTIONS.some((k) => k in parsed)) {
    throw new Error('备份文件缺少有效的 MyLife 模块数据');
  }
  if (isNativeApp()) {
    const fs = getNativeFs();
    const safetyBackup = await createNativeSafetyBackup(fs, 'pre-restore');
    const saved = await writeNativeData(fs, parsed, { createAutoBackup: true });
    replaceAllData(saved.data);
    return { ok: true, data: saved.data, safetyBackup };
  }

  const res = await fetch('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parsed),
  });
  const result = await res.json();
  if (!res.ok || !result.ok) throw new Error(result.error || '导入失败');
  replaceAllData(result.data);
  return result;
}

export async function resetAllData(mode) {
  if (mode !== 'demo' && mode !== 'empty') {
    throw new Error('未知的重置模式');
  }
  if (isNativeApp()) {
    const fs = getNativeFs();
    const safetyBackup = await createNativeSafetyBackup(fs, 'pre-reset');
    const nextData = mode === 'demo' ? createDemoData() : createDefaultData();
    const saved = await writeNativeData(fs, nextData, { createAutoBackup: true });
    replaceAllData(saved.data);
    return { ok: true, data: saved.data, safetyBackup };
  }

  const res = await fetch('/api/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  const result = await res.json();
  if (!res.ok || !result.ok) throw new Error(result.error || '操作失败');
  replaceAllData(result.data);
  return result;
}

export async function restoreBackupSnapshot(filename) {
  if (!isSafeBackupFilename(filename)) {
    throw new Error('非法的快照文件名');
  }
  if (isNativeApp()) {
    const fs = getNativeFs();
    let rawBackup = null;
    if (fs) {
      const res = await fs.readFile({
        path: `${NATIVE_BACKUPS_DIR}/${filename}`,
        directory: 'DATA',
        encoding: 'utf8',
      });
      rawBackup = typeof res?.data === 'string' ? res.data : null;
    } else {
      const map = getFallbackBackupsMap();
      rawBackup = map[filename]?.data || null;
    }
    if (!rawBackup) throw new Error('未找到指定的备份快照');
    const parsed = JSON.parse(rawBackup);
    const safetyBackup = await createNativeSafetyBackup(fs, 'pre-restore');
    const saved = await writeNativeData(fs, parsed, { createAutoBackup: true });
    replaceAllData(saved.data);
    return { ok: true, data: saved.data, safetyBackup };
  }

  const r = await fetch('/api/backups/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename }),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || '恢复失败');
  replaceAllData(data.data);
  return data;
}
