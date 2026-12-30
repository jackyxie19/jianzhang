import {
  APP_VERSION,
  BACKUP_KEY,
  DEFAULT_CATEGORIES,
  PLATFORMS,
  STORAGE_KEY,
} from './config.js';
import { isValidISODate } from './model.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function freshSettings() {
  return {
    defaultBudget: 0,
    budgets: {},
    lastPlatform: 'wechat',
    installTipDismissed: false,
    hasSeenInstallGuide: false,
    lastTab: 'home',
  };
}

function freshData() {
  return {
    version: APP_VERSION,
    categories: clone(DEFAULT_CATEGORIES),
    transactions: [],
    settings: freshSettings(),
  };
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `txn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeTransaction(input) {
  const amountCents = Number(input.amountCents);
  if (!Number.isFinite(amountCents) || amountCents <= 0) return null;
  if (!isValidISODate(String(input.date || ''))) return null;
  const platformIds = new Set(PLATFORMS.map((platform) => platform.id));
  return {
    id: String(input.id || makeId()),
    amountCents: Math.round(amountCents),
    date: String(input.date),
    time: /^\d{2}:\d{2}$/.test(String(input.time || '')) ? String(input.time) : '00:00',
    platform: platformIds.has(input.platform) ? input.platform : 'other',
    categoryId: String(input.categoryId || 'other'),
    merchant: String(input.merchant || '').trim().slice(0, 120),
    source: ['manual', 'screenshot', 'text', 'shortcut', 'import'].includes(input.source)
      ? input.source
      : 'manual',
    createdAt: String(input.createdAt || new Date().toISOString()),
    updatedAt: String(input.updatedAt || input.createdAt || new Date().toISOString()),
  };
}

function normalizeSettings(raw) {
  const base = freshSettings();
  if (!raw || typeof raw !== 'object') return base;
  const budgets = {};
  if (raw.budgets && typeof raw.budgets === 'object') {
    for (const [month, value] of Object.entries(raw.budgets)) {
      if (/^\d{4}-\d{2}$/.test(month) && Number.isFinite(Number(value)) && Number(value) > 0) {
        budgets[month] = Math.round(Number(value) * 100) / 100;
      }
    }
  }
  const platformIds = new Set(PLATFORMS.map((platform) => platform.id));
  const defaultBudget = Number(raw.defaultBudget);
  return {
    ...base,
    defaultBudget: Number.isFinite(defaultBudget) && defaultBudget > 0
      ? Math.round(defaultBudget * 100) / 100
      : 0,
    budgets,
    lastPlatform: platformIds.has(raw.lastPlatform) ? raw.lastPlatform : base.lastPlatform,
    installTipDismissed: Boolean(raw.installTipDismissed),
    hasSeenInstallGuide: Boolean(raw.hasSeenInstallGuide),
    lastTab: ['home', 'stats', 'budget'].includes(raw.lastTab) ? raw.lastTab : 'home',
  };
}

function normalizeCategories(raw) {
  if (!Array.isArray(raw)) return null;
  const categories = [];
  const seen = new Set();
  for (const category of raw) {
    if (!category || !category.id || seen.has(category.id)) continue;
    seen.add(category.id);
    categories.push({
      id: String(category.id),
      name: String(category.name || '未命名').slice(0, 12),
      icon: String(category.icon || 'dots'),
      color: /^#[0-9a-f]{6}$/i.test(String(category.color || '')) ? category.color : '#7c8177',
      keywords: Array.isArray(category.keywords) ? category.keywords.map(String) : [],
    });
  }
  if (!categories.some((category) => category.id === 'other')) {
    categories.push(clone(DEFAULT_CATEGORIES.find((category) => category.id === 'other')));
  }
  return categories;
}

function normalizeData(raw) {
  if (!raw || typeof raw !== 'object') return freshData();
  const categories = normalizeCategories(raw.categories) || clone(DEFAULT_CATEGORIES);
  const categoryIds = new Set(categories.map((category) => category.id));
  const transactions = Array.isArray(raw.transactions)
    ? raw.transactions
      .map((txn) => {
        const sanitized = sanitizeTransaction(txn);
        if (!sanitized) return null;
        if (!categoryIds.has(sanitized.categoryId)) sanitized.categoryId = 'other';
        return sanitized;
      })
      .filter(Boolean)
    : [];
  return {
    version: APP_VERSION,
    categories,
    transactions,
    settings: normalizeSettings(raw.settings),
  };
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshData();
    return normalizeData(JSON.parse(raw));
  } catch (error) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) localStorage.setItem(BACKUP_KEY, raw);
    } catch {
      // Ignore corruption-backup failures.
    }
    console.warn('读取账本失败，已使用空账本。', error);
    return freshData();
  }
}

let data = loadData();
let storageWarning = '';

export function getData() {
  return data;
}

export function getStorageWarning() {
  return storageWarning;
}

export function save() {
  try {
    data.version = APP_VERSION;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    storageWarning = '';
    return true;
  } catch (error) {
    console.warn('保存失败', error);
    storageWarning = '手机存储空间不足，最近的修改可能未保存。请先导出备份。';
    return false;
  }
}

export function getTransactions() {
  return data.transactions;
}

export function getTransaction(id) {
  return data.transactions.find((txn) => txn.id === id) || null;
}

export function addTransaction(input) {
  const transaction = sanitizeTransaction({
    ...input,
    id: makeId(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  if (!transaction) throw new Error('金额或日期无效');
  if (!data.categories.some((category) => category.id === transaction.categoryId)) {
    transaction.categoryId = 'other';
  }
  data.transactions.push(transaction);
  save();
  return transaction;
}

export function updateTransaction(id, patch) {
  const existing = getTransaction(id);
  if (!existing) throw new Error('这笔记录不存在');
  const updated = sanitizeTransaction({ ...existing, ...patch, id, updatedAt: new Date().toISOString() });
  if (!updated) throw new Error('金额或日期无效');
  if (!data.categories.some((category) => category.id === updated.categoryId)) {
    updated.categoryId = 'other';
  }
  data.transactions = data.transactions.map((txn) => (txn.id === id ? updated : txn));
  save();
  return updated;
}

export function deleteTransaction(id) {
  const existing = getTransaction(id);
  if (!existing) return null;
  data.transactions = data.transactions.filter((txn) => txn.id !== id);
  save();
  return existing;
}

export function restoreTransaction(transaction) {
  if (!transaction) return;
  const restored = sanitizeTransaction(transaction);
  if (!restored) return;
  data.transactions.push(restored);
  save();
}

export function setLastPlatform(platformId) {
  if (!PLATFORMS.some((platform) => platform.id === platformId)) return;
  data.settings.lastPlatform = platformId;
  save();
}

export function setDefaultBudgetCents(cents) {
  const value = Math.round(Number(cents) || 0) / 100;
  data.settings.defaultBudget = value > 0 ? Math.round(value * 100) / 100 : 0;
  save();
}

export function setMonthBudgetCents(month, cents) {
  const value = Math.round(Number(cents) || 0) / 100;
  if (!/^\d{4}-\d{2}$/.test(month)) return;
  if (value > 0) {
    data.settings.budgets[month] = Math.round(value * 100) / 100;
  } else {
    delete data.settings.budgets[month];
  }
  save();
}

export function clearMonthBudget(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return;
  delete data.settings.budgets[month];
  save();
}

export function setBudget(month, cents, useAsDefault) {
  if (useAsDefault) {
    setDefaultBudgetCents(cents);
    clearMonthBudget(month);
  } else {
    setMonthBudgetCents(month, cents);
  }
}

export function addCategory(input) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('请填写类型名称');
  if (data.categories.some((category) => category.name === name)) throw new Error('已有同名类型');
  const category = {
    id: `cat_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    name: name.slice(0, 12),
    icon: String(input.icon || 'dots'),
    color: /^#[0-9a-f]{6}$/i.test(String(input.color || '')) ? input.color : '#7c8177',
    keywords: [name],
  };
  data.categories.push(category);
  save();
  return category;
}

export function updateCategory(id, patch) {
  const existing = data.categories.find((category) => category.id === id);
  if (!existing) throw new Error('类型不存在');
  const name = String(patch.name || existing.name).trim();
  if (!name) throw new Error('请填写类型名称');
  if (data.categories.some((category) => category.id !== id && category.name === name)) {
    throw new Error('已有同名类型');
  }
  const updated = {
    ...existing,
    name: name.slice(0, 12),
    icon: String(patch.icon || existing.icon),
    color: /^#[0-9a-f]{6}$/i.test(String(patch.color || '')) ? patch.color : existing.color,
  };
  data.categories = data.categories.map((category) => (category.id === id ? updated : category));
  save();
  return updated;
}

export function deleteCategory(id) {
  if (id === 'other') throw new Error('“其他”类型不能删除');
  const exists = data.categories.some((category) => category.id === id);
  if (!exists) return 0;
  data.categories = data.categories.filter((category) => category.id !== id);
  let affected = 0;
  for (const txn of data.transactions) {
    if (txn.categoryId === id) {
      txn.categoryId = 'other';
      affected += 1;
    }
  }
  save();
  return affected;
}

export function setInstallTipDismissed(value) {
  data.settings.installTipDismissed = Boolean(value);
  save();
}

export function setHasSeenInstallGuide(value) {
  data.settings.hasSeenInstallGuide = Boolean(value);
  save();
}

export function setLastTab(tab) {
  if (!['home', 'stats', 'budget'].includes(tab)) return;
  data.settings.lastTab = tab;
  save();
}

export function exportJSON() {
  return JSON.stringify({
    app: 'jianzhang',
    exportedAt: new Date().toISOString(),
    ...data,
  }, null, 2);
}

export function exportCSV() {
  const rows = [
    ['日期', '时间', '平台', '商品类型', '金额（元）', '商户/备注', '录入方式'],
  ];
  const platformMap = Object.fromEntries(PLATFORMS.map((platform) => [platform.id, platform.name]));
  const sourceLabels = {
    manual: '手动录入',
    screenshot: '截图识别',
    text: '文字识别',
    shortcut: '快捷指令',
    import: '导入备份',
  };
  const categoryMap = Object.fromEntries(data.categories.map((category) => [category.id, category.name]));
  const sorted = [...data.transactions].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  for (const txn of sorted) {
    rows.push([
      txn.date,
      txn.time,
      platformMap[txn.platform] || '其他',
      categoryMap[txn.categoryId] || '其他',
      (txn.amountCents / 100).toFixed(2),
      txn.merchant || '',
      sourceLabels[txn.source] || '手动录入',
    ]);
  }
  const csv = rows.map((row) => row.map((cell) => {
    const text = String(cell ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(',')).join('\r\n');
  return `\ufeff${csv}`;
}

export function importBackup(payload) {
  let parsed = payload;
  if (typeof payload === 'string') {
    parsed = JSON.parse(payload);
  }
  const normalized = normalizeData(parsed);
  if (!Array.isArray(parsed.transactions)) throw new Error('备份文件缺少流水数据');
  const existingIds = new Set(data.transactions.map((txn) => txn.id));
  const existingCategoryIds = new Set(data.categories.map((category) => category.id));
  let addedTransactions = 0;
  let addedCategories = 0;

  for (const category of normalized.categories) {
    if (!existingCategoryIds.has(category.id)) {
      data.categories.push(category);
      existingCategoryIds.add(category.id);
      addedCategories += 1;
    }
  }
  const validCategoryIds = new Set(data.categories.map((category) => category.id));
  for (const txn of normalized.transactions) {
    if (existingIds.has(txn.id)) continue;
    if (!validCategoryIds.has(txn.categoryId)) txn.categoryId = 'other';
    data.transactions.push(txn);
    existingIds.add(txn.id);
    addedTransactions += 1;
  }

  if (normalized.settings.defaultBudget > data.settings.defaultBudget) {
    data.settings.defaultBudget = normalized.settings.defaultBudget;
  }
  data.settings.budgets = { ...data.settings.budgets, ...normalized.settings.budgets };
  save();
  return { addedTransactions, addedCategories };
}

export function resetAll() {
  data = freshData();
  save();
  return data;
}
