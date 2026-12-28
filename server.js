'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3847;
const SHOULD_OPEN = process.argv.includes('--open');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'mylife-data.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_AUTO_BACKUPS = 30;

const ALLOWED_SECTIONS = new Set([
  'memos',
  'today',
  'fitness',
  'diet',
  'finance',
  'settings',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getLocalDateStr(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function shiftLocalDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateStr(dt);
}

function getLocalTimestampStr(date = new Date()) {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function busySleep(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // brief synchronous retry delay for Windows rename locks
  }
}

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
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
    meta: {
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    },
    memos: [],
    today: {
      days: {},
    },
    fitness: {
      weeklyPlan: createDefaultWeeklyPlan(),
      logs: [],
      weights: [],
    },
    diet: {
      days: {},
      recipes: [],
    },
    finance: {
      expenses: [],
    },
    settings: createDefaultSettings(),
  };
}

function createDemoData() {
  const now = new Date().toISOString();
  const today = getLocalDateStr();
  const yesterday = shiftLocalDateStr(today, -1);
  const dayMinus2 = shiftLocalDateStr(today, -2);
  const dayMinus4 = shiftLocalDateStr(today, -4);
  const dayMinus7 = shiftLocalDateStr(today, -7);
  const dayMinus10 = shiftLocalDateStr(today, -10);

  return {
    meta: {
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    },
    memos: [
      {
        id: 'memo_d1',
        text: '周五前把周度复盘清单整理好，顺便检查备份目录空间。',
        pinned: true,
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'memo_d2',
        text: '下次买咖啡豆试试中深烘拼配，做冷萃应该不错。',
        pinned: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'memo_d3',
        text: '周末抽空整理一下书桌和常用电子设备充电线。',
        pinned: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    today: {
      days: {
        [yesterday]: {
          tasks: [
            {
              id: 't_y1',
              title: '整理本周工作与生活待办清单',
              period: 'afternoon',
              isFocus: true,
              priority: 'high',
              done: true,
              note: '已完成梳理',
              createdAt: now,
            },
            {
              id: 't_y2',
              title: '采购下周高蛋白早餐食材',
              period: 'evening',
              isFocus: false,
              priority: 'medium',
              done: false,
              note: '昨天收尾晚了，顺延到今天',
              createdAt: now,
            },
          ],
          reflection: '上午专注度不错，下午记得给核心事项留整块时间。',
        },
        [today]: {
          tasks: [
            {
              id: 't_t1',
              title: '完成本周重点工作方案梳理',
              period: 'morning',
              isFocus: true,
              priority: 'high',
              done: false,
              note: '重点补充执行时间表与关键节点',
              createdAt: now,
            },
            {
              id: 't_t2',
              title: '核对本周日常支出并更新预算进度',
              period: 'afternoon',
              isFocus: true,
              priority: 'high',
              done: true,
              note: '已完成记录',
              createdAt: now,
            },
            {
              id: 't_t3',
              title: '安排下周三餐与常吃食谱搭配',
              period: 'afternoon',
              isFocus: false,
              priority: 'medium',
              done: false,
              note: '',
              createdAt: now,
            },
            {
              id: 't_t4',
              title: '傍晚力量训练 45 分钟 + 拉伸',
              period: 'evening',
              isFocus: false,
              priority: 'medium',
              done: false,
              note: '',
              createdAt: now,
            },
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
          exercises: [
            { id: 'ex_4', kind: 'cardio', name: '轻松慢跑', durationMin: 32, distanceKm: 5.1 },
          ],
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
            breakfast: {
              planned: '全麦吐司2片 + 煎蛋2个 + 黑咖啡',
              actual: '全麦吐司2片 + 煎蛋2个 + 美式',
              checked: true,
              calories: 420,
              protein: 22,
            },
            lunch: {
              planned: '鸡胸肉杂粮饭 + 清炒西兰花',
              actual: '',
              checked: false,
              calories: null,
              protein: null,
            },
            dinner: {
              planned: '番茄牛肉豆腐汤 + 少许米饭',
              actual: '',
              checked: false,
              calories: null,
              protein: null,
            },
            snack: {
              planned: '无糖酸奶 + 一小把坚果',
              actual: '',
              checked: false,
              calories: null,
              protein: null,
            },
          },
        },
      },
      recipes: [
        {
          id: 'rc_1',
          name: '高蛋白快手早餐盘',
          mealType: 'breakfast',
          description: '全麦吐司 + 2个水煮蛋/煎蛋 + 半根黄瓜 + 黑咖啡',
          calories: 410,
          protein: 22,
          createdAt: now,
        },
        {
          id: 'rc_2',
          name: '香煎鸡胸肉糙米碗',
          mealType: 'lunch',
          description: '鸡胸肉150g + 糙米饭1拳 + 西兰花与圣女果',
          calories: 560,
          protein: 42,
          createdAt: now,
        },
        {
          id: 'rc_3',
          name: '番茄嫩豆腐牛肉汤',
          mealType: 'dinner',
          description: '番茄2个炒出汁 + 瘦牛肉120g + 嫩豆腐半盒，少油少盐',
          calories: 380,
          protein: 34,
          createdAt: now,
        },
      ],
    },
    finance: {
      expenses: [
        {
          id: 'exp_1',
          date: today,
          amount: 32.5,
          category: '餐饮',
          paymentMethod: '微信支付',
          note: '工作日午餐轻食',
          createdAt: now,
        },
        {
          id: 'exp_2',
          date: today,
          amount: 16,
          category: '餐饮',
          paymentMethod: '支付宝',
          note: '冰美式',
          createdAt: now,
        },
        {
          id: 'exp_3',
          date: yesterday,
          amount: 68,
          category: '健身饮食',
          paymentMethod: '微信支付',
          note: '鸡胸肉、牛肉和蔬菜采购',
          createdAt: now,
        },
        {
          id: 'exp_4',
          date: yesterday,
          amount: 12,
          category: '交通',
          paymentMethod: '支付宝',
          note: '地铁通勤',
          createdAt: now,
        },
        {
          id: 'exp_5',
          date: dayMinus2,
          amount: 89,
          category: '学习',
          paymentMethod: '信用卡',
          note: '产品设计参考书',
          createdAt: now,
        },
        {
          id: 'exp_6',
          date: dayMinus4,
          amount: 145,
          category: '日用',
          paymentMethod: '微信支付',
          note: '生活纸品与洗护补充',
          createdAt: now,
        },
      ],
    },
    settings: createDefaultSettings(),
  };
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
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

function normalizeState(raw) {
  const base = createDefaultData();
  if (!isPlainObject(raw)) return base;

  if (isPlainObject(raw.meta)) {
    base.meta = { ...base.meta, ...raw.meta };
  }
  if (Array.isArray(raw.memos)) {
    base.memos = raw.memos;
  }
  if (isPlainObject(raw.today)) {
    base.today = {
      days: isPlainObject(raw.today.days) ? raw.today.days : {},
    };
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

function pruneAutoBackups() {
  try {
    const autoFiles = fs
      .readdirSync(BACKUPS_DIR)
      .filter((name) => /^auto-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .sort()
      .reverse();
    for (const name of autoFiles.slice(MAX_AUTO_BACKUPS)) {
      fs.unlinkSync(path.join(BACKUPS_DIR, name));
    }
  } catch (err) {
    console.warn('清理旧自动备份时出现提示:', err.message);
  }
}

function writeFileAtomicSync(targetPath, content) {
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  let renamed = false;
  for (let i = 0; i < 3; i++) {
    try {
      fs.renameSync(tmpPath, targetPath);
      renamed = true;
      break;
    } catch (err) {
      if ((err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES') && i < 2) {
        busySleep(30);
        continue;
      }
      break;
    }
  }
  if (!renamed) {
    fs.writeFileSync(targetPath, content, 'utf8');
    try {
      fs.unlinkSync(tmpPath);
    } catch (_) {
      // ignore cleanup errors
    }
  }
}

function saveStateAtomic(nextState, { createDailyBackup = true } = {}) {
  ensureDirs();
  const json = JSON.stringify(nextState, null, 2);
  writeFileAtomicSync(DATA_FILE, json);

  if (createDailyBackup) {
    const todayStr = getLocalDateStr();
    const autoPath = path.join(BACKUPS_DIR, `auto-${todayStr}.json`);
    if (!fs.existsSync(autoPath)) {
      try {
        fs.writeFileSync(autoPath, json, 'utf8');
        pruneAutoBackups();
      } catch (err) {
        console.warn('创建每日自动备份失败:', err.message);
      }
    }
  }
}

function createSafetyBackup(prefix) {
  ensureDirs();
  if (!fs.existsSync(DATA_FILE)) return null;
  const filename = `${prefix}-${getLocalTimestampStr()}.json`;
  const target = path.join(BACKUPS_DIR, filename);
  fs.copyFileSync(DATA_FILE, target);
  return filename;
}

function loadInitialState() {
  ensureDirs();
  if (!fs.existsSync(DATA_FILE)) {
    const fresh = createDefaultData();
    saveStateAtomic(fresh, { createDailyBackup: true });
    return fresh;
  }
  try {
    const rawText = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(rawText);
    return normalizeState(parsed);
  } catch (err) {
    console.error('读取主数据文件失败，正在保存损坏副本并重建空数据:', err.message);
    try {
      const corruptName = `corrupt-${getLocalTimestampStr()}.json`;
      fs.copyFileSync(DATA_FILE, path.join(BACKUPS_DIR, corruptName));
    } catch (_) {
      // ignore
    }
    const fresh = createDefaultData();
    saveStateAtomic(fresh, { createDailyBackup: false });
    return fresh;
  }
}

let state = loadInitialState();

function listBackups() {
  ensureDirs();
  return fs
    .readdirSync(BACKUPS_DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const fullPath = path.join(BACKUPS_DIR, name);
      const stat = fs.statSync(fullPath);
      return {
        filename: name,
        sizeBytes: stat.size,
        mtime: stat.mtime.toISOString(),
        kind: name.startsWith('auto-')
          ? '每日自动备份'
          : name.startsWith('pre-restore-')
            ? '恢复前快照'
            : name.startsWith('pre-reset-')
              ? '重置前快照'
              : '快照备份',
      };
    })
    .sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('请求内容过大，超过 10MB 限制');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        if (!text.trim()) {
          resolve({});
          return;
        }
        resolve(JSON.parse(text));
      } catch (_) {
        const err = new Error('无效的 JSON 格式');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function validateSectionPayload(key, payload) {
  switch (key) {
    case 'memos':
      return Array.isArray(payload);
    case 'today':
      return isPlainObject(payload) && isPlainObject(payload.days);
    case 'fitness':
      return (
        isPlainObject(payload) &&
        isPlainObject(payload.weeklyPlan) &&
        Array.isArray(payload.logs) &&
        Array.isArray(payload.weights)
      );
    case 'diet':
      return (
        isPlainObject(payload) &&
        isPlainObject(payload.days) &&
        Array.isArray(payload.recipes)
      );
    case 'finance':
      return isPlainObject(payload) && Array.isArray(payload.expenses);
    case 'settings':
      return isPlainObject(payload);
    default:
      return false;
  }
}

function serveStatic(reqPath, res) {
  let cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  const relative = path.relative(PUBLIC_DIR, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(resolved);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  res.end(content);
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const pathname = parsedUrl.pathname;
    const method = req.method || 'GET';

    // API Routes
    if (pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, version: '1.0.0', port: PORT });
      return;
    }

    if (pathname === '/api/data' && method === 'GET') {
      sendJson(res, 200, state);
      return;
    }

    if (pathname.startsWith('/api/section/') && method === 'PUT') {
      const key = pathname.slice('/api/section/'.length);
      if (!ALLOWED_SECTIONS.has(key)) {
        sendJson(res, 400, { ok: false, error: `不支持的模块字段: ${key}` });
        return;
      }
      const body = await readJsonBody(req);
      if (!validateSectionPayload(key, body)) {
        sendJson(res, 400, { ok: false, error: `模块 ${key} 的数据格式无效` });
        return;
      }
      const nextSection = key === 'settings' ? normalizeSettings(body) : body;
      state = {
        ...state,
        [key]: nextSection,
        meta: {
          ...state.meta,
          updatedAt: new Date().toISOString(),
        },
      };
      saveStateAtomic(state, { createDailyBackup: true });
      sendJson(res, 200, { ok: true, updatedAt: state.meta.updatedAt });
      return;
    }

    if (pathname === '/api/meta' && method === 'GET') {
      let fileSizeBytes = 0;
      try {
        fileSizeBytes = fs.statSync(DATA_FILE).size;
      } catch (_) {
        fileSizeBytes = 0;
      }
      sendJson(res, 200, {
        dataFilePath: DATA_FILE,
        backupsDirPath: BACKUPS_DIR,
        fileSizeBytes,
        updatedAt: state.meta.updatedAt,
        backups: listBackups(),
      });
      return;
    }

    if (pathname === '/api/export' && method === 'GET') {
      const filename = `mylife-backup-${getLocalDateStr()}.json`;
      const body = JSON.stringify(state, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }

    if (pathname === '/api/import' && method === 'POST') {
      const body = await readJsonBody(req);
      if (!isPlainObject(body)) {
        sendJson(res, 400, { ok: false, error: '备份文件内容必须是 JSON 对象' });
        return;
      }
      const knownKeys = [...ALLOWED_SECTIONS].filter((k) => k in body);
      if (knownKeys.length === 0) {
        sendJson(res, 400, { ok: false, error: '未识别到有效的 MyLife 数据模块' });
        return;
      }
      const safetyBackup = createSafetyBackup('pre-restore');
      const normalized = normalizeState(body);
      normalized.meta.updatedAt = new Date().toISOString();
      state = normalized;
      saveStateAtomic(state, { createDailyBackup: true });
      sendJson(res, 200, { ok: true, safetyBackup, data: state });
      return;
    }

    if (pathname === '/api/backups/restore' && method === 'POST') {
      const body = await readJsonBody(req);
      const filename = typeof body.filename === 'string' ? body.filename : '';
      if (
        !filename ||
        path.basename(filename) !== filename ||
        filename.includes('..') ||
        !filename.endsWith('.json')
      ) {
        sendJson(res, 400, { ok: false, error: '非法的备份文件名' });
        return;
      }
      const fullPath = path.join(BACKUPS_DIR, filename);
      if (!fs.existsSync(fullPath)) {
        sendJson(res, 404, { ok: false, error: '找不到指定的备份文件' });
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const safetyBackup = createSafetyBackup('pre-restore');
      const normalized = normalizeState(parsed);
      normalized.meta.updatedAt = new Date().toISOString();
      state = normalized;
      saveStateAtomic(state, { createDailyBackup: false });
      sendJson(res, 200, { ok: true, safetyBackup, data: state });
      return;
    }

    if (pathname === '/api/reset' && method === 'POST') {
      const body = await readJsonBody(req);
      const mode = body.mode === 'demo' ? 'demo' : body.mode === 'empty' ? 'empty' : null;
      if (!mode) {
        sendJson(res, 400, { ok: false, error: '无效的重置模式' });
        return;
      }
      const safetyBackup = createSafetyBackup('pre-reset');
      state = mode === 'demo' ? createDemoData() : createDefaultData();
      saveStateAtomic(state, { createDailyBackup: false });
      sendJson(res, 200, { ok: true, safetyBackup, data: state });
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: '接口不存在' });
      return;
    }

    serveStatic(pathname, res);
  } catch (err) {
    const code = err.statusCode || 500;
    console.error('处理请求出错:', err.message);
    sendJson(res, code, { ok: false, error: err.message || '服务器内部错误' });
  }
});

function openBrowser(url) {
  if (process.platform !== 'win32') return;
  try {
    const child = spawn('cmd', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch (err) {
    console.warn('自动打开浏览器失败，请手动访问:', url, err.message);
  }
}

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    const url = `http://${HOST}:${PORT}`;
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) {
        console.log(`MyLife 服务已在运行中，请直接访问: ${url}`);
        if (SHOULD_OPEN) openBrowser(url);
        process.exit(0);
        return;
      }
    } catch (_) {
      // port used by another program
    }
    console.error(`[错误] 端口 ${PORT} 已被其他程序占用，请关闭占用程序或更换 PORT 后重试。`);
    process.exit(1);
    return;
  }
  console.error('[错误] 启动本地服务失败:', err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log('===============================================');
  console.log('  MyLife 个人工作与生活空间 已启动（纯本地离线）');
  console.log(`  访问地址: ${url}`);
  console.log(`  数据文件: ${DATA_FILE}`);
  console.log(`  备份目录: ${BACKUPS_DIR}`);
  console.log('  提示: 使用期间请保持此窗口开启，关闭即停止服务');
  console.log('===============================================');
  if (SHOULD_OPEN) {
    openBrowser(url);
  }
});
