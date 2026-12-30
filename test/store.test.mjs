import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { BACKUP_KEY, DEFAULT_CATEGORIES } from '../js/config.js';

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }

  get length() {
    return this.map.size;
  }

  key(index) {
    return [...this.map.keys()][index] ?? null;
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    this.map.set(key, String(value));
  }

  removeItem(key) {
    this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }
}

globalThis.localStorage = new MemoryStorage();

const store = await import('../js/store.js');

beforeEach(() => {
  localStorage.clear();
  store.resetAll();
});

test('starts with the default categories and no transactions', () => {
  const data = store.getData();
  assert.equal(data.transactions.length, 0);
  assert.equal(data.categories.length, DEFAULT_CATEGORIES.length);
  assert.equal(data.settings.lastPlatform, 'wechat');
});

test('adds, updates, deletes and restores transactions', () => {
  const txn = store.addTransaction({
    amountCents: 2580,
    date: '2026-12-30',
    time: '09:15',
    platform: 'wechat',
    categoryId: 'food',
    merchant: '瑞幸咖啡',
    source: 'text',
  });
  assert.ok(txn.id);
  assert.equal(store.getTransactions().length, 1);
  assert.equal(store.getTransaction(txn.id).amountCents, 2580);

  const updated = store.updateTransaction(txn.id, { amountCents: 3000, categoryId: 'daily' });
  assert.equal(updated.amountCents, 3000);
  assert.equal(updated.categoryId, 'daily');
  assert.ok(updated.updatedAt >= txn.updatedAt);

  const removed = store.deleteTransaction(txn.id);
  assert.equal(removed.id, txn.id);
  assert.equal(store.getTransactions().length, 0);
  store.restoreTransaction(removed);
  assert.equal(store.getTransactions().length, 1);

  assert.throws(() => store.addTransaction({ amountCents: 0, date: '2026-12-30' }), /金额或日期无效/);
  assert.throws(() => store.addTransaction({ amountCents: 100, date: '2026-02-30' }), /金额或日期无效/);
});

test('saves default and month-specific budgets', () => {
  store.setBudget('2026-12', 100000, true);
  assert.equal(store.getData().settings.defaultBudget, 1000);
  assert.equal(store.getData().settings.budgets['2026-12'], undefined);

  store.setBudget('2026-12', 80000, false);
  assert.equal(store.getData().settings.budgets['2026-12'], 800);

  store.clearMonthBudget('2026-12');
  assert.equal(store.getData().settings.budgets['2026-12'], undefined);

  store.setMonthBudgetCents('2027-01', 0);
  assert.equal(store.getData().settings.budgets['2027-01'], undefined);

  store.setBudget('2027-02', 60000, true);
  assert.equal(store.getData().settings.defaultBudget, 600);
});

test('custom categories can be edited and deleted without losing entries', () => {
  const category = store.addCategory({ name: '宠物', color: '#a65e76', icon: 'pet' });
  assert.equal(category.name, '宠物');
  assert.deepEqual(category.keywords, ['宠物']);
  assert.throws(() => store.addCategory({ name: '宠物' }), /已有同名类型/);

  const updated = store.updateCategory(category.id, { name: '毛孩子', color: '#3f7d8c' });
  assert.equal(updated.name, '毛孩子');
  assert.equal(updated.color, '#3f7d8c');

  store.addTransaction({
    amountCents: 1200,
    date: '2026-12-30',
    categoryId: category.id,
    platform: 'alipay',
  });
  const affected = store.deleteCategory(category.id);
  assert.equal(affected, 1);
  assert.equal(store.getTransactions()[0].categoryId, 'other');
  assert.throws(() => store.deleteCategory('other'), /不能删除/);
});

test('JSON export includes app metadata and CSV escapes text', () => {
  store.addTransaction({
    amountCents: 1234,
    date: '2026-12-30',
    time: '10:00',
    platform: 'wechat',
    categoryId: 'food',
    merchant: '咖啡,店"一号',
    source: 'manual',
  });
  const exported = JSON.parse(store.exportJSON());
  assert.equal(exported.app, 'jianzhang');
  assert.equal(exported.transactions.length, 1);
  assert.ok(exported.exportedAt);

  const csv = store.exportCSV();
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /日期,时间,平台,商品类型,金额（元）,商户\/备注,录入方式/);
  assert.match(csv, /"咖啡,店""一号"/);
  assert.match(csv, /手动录入/);
});

test('import merges new transactions and categories safely', () => {
  const custom = store.addCategory({ name: '宠物', color: '#a65e76', icon: 'pet' });
  store.addTransaction({
    amountCents: 8800,
    date: '2026-12-30',
    platform: 'wechat',
    categoryId: custom.id,
    merchant: '宠物店',
  });
  const backup = store.exportJSON();

  store.resetAll();
  assert.equal(store.getTransactions().length, 0);

  const first = store.importBackup(backup);
  assert.equal(first.addedTransactions, 1);
  assert.equal(first.addedCategories, 1);
  assert.equal(store.getTransactions().length, 1);
  assert.ok(store.getData().categories.some((category) => category.id === custom.id));

  const second = store.importBackup(backup);
  assert.equal(second.addedTransactions, 0);
  assert.equal(second.addedCategories, 0);
  assert.equal(store.getTransactions().length, 1);

  assert.throws(() => store.importBackup('{"foo":1}'), /缺少流水数据/);
  assert.throws(() => store.importBackup('not json'), SyntaxError);
});

test('a failed save leaves a storage warning and preserves the in-memory entry', () => {
  const originalSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = () => {
    throw new Error('QuotaExceededError');
  };

  const txn = store.addTransaction({
    amountCents: 500,
    date: '2026-12-30',
    platform: 'cash',
  });

  assert.equal(store.getTransactions().length, 1);
  assert.equal(store.getTransaction(txn.id).amountCents, 500);
  assert.match(store.getStorageWarning(), /存储空间不足/);

  localStorage.setItem = originalSetItem;
  assert.equal(store.save(), true);
  assert.equal(store.getStorageWarning(), '');
});

test('corrupt storage is backed up and replaced with a clean ledger', async () => {
  // This behavior lives at module-load time, so verify it through a fresh import.
  const corrupt = '{this is not valid json';
  localStorage.clear();
  localStorage.setItem('jianzhang:v1', corrupt);
  const query = `corrupt-test-${Date.now()}`;
  const fresh = await import(`../js/store.js?${query}`);
  assert.equal(localStorage.getItem(BACKUP_KEY), corrupt);
  assert.equal(fresh.getTransactions().length, 0);
});
