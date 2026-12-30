import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addDays,
  addMonths,
  averagePerDay,
  budgetForMonth,
  budgetSource,
  budgetState,
  buildTrend,
  daysInMonth,
  formatCompactMoney,
  formatMoney,
  getPeriodRange,
  groupByCategory,
  groupByPlatform,
  groupTransactionsByDate,
  highestTransaction,
  isValidISODate,
  monthRange,
  parseAmountToCents,
  periodLabel,
  rangeDays,
  sortTransactions,
  startOfWeek,
  endOfWeek,
  sumCents,
} from '../js/model.js';
import { DEFAULT_CATEGORIES } from '../js/config.js';

const TXNS = [
  { id: 'a', amountCents: 2580, date: '2026-12-28', time: '09:15', platform: 'wechat', categoryId: 'food', merchant: '瑞幸', createdAt: '2026-12-28T09:15:00.000Z' },
  { id: 'b', amountCents: 3650, date: '2026-12-30', time: '12:05', platform: 'alipay', categoryId: 'food', merchant: '美团外卖', createdAt: '2026-12-30T12:05:00.000Z' },
  { id: 'c', amountCents: 12800, date: '2026-12-30', time: '18:40', platform: 'bank', categoryId: 'daily', merchant: '盒马', createdAt: '2026-12-30T18:40:00.000Z' },
  { id: 'd', amountCents: 4500, date: '2026-11-30', time: '08:00', platform: 'applepay', categoryId: 'transit', merchant: '滴滴', createdAt: '2026-11-30T08:00:00.000Z' },
];

test('date helpers use local calendar days', () => {
  assert.equal(isValidISODate('2026-12-30'), true);
  assert.equal(isValidISODate('2026-02-30'), false);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(daysInMonth('2024-02'), 29);
  assert.equal(daysInMonth('2026-02'), 28);
  assert.deepEqual(monthRange('2026-12'), { start: '2026-12-01', end: '2026-12-31' });
  assert.equal(startOfWeek('2026-12-30'), '2026-12-28');
  assert.equal(endOfWeek('2026-12-30'), '2027-01-03');
});

test('period ranges cover day, week, month, year and custom', () => {
  assert.deepEqual(getPeriodRange('day', '2026-12-30'), { start: '2026-12-30', end: '2026-12-30' });
  assert.deepEqual(getPeriodRange('week', '2026-12-30'), { start: '2026-12-28', end: '2027-01-03' });
  assert.deepEqual(getPeriodRange('month', '2026-12-30'), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(getPeriodRange('year', '2026-12-30'), { start: '2026-01-01', end: '2026-12-31' });
  assert.deepEqual(
    getPeriodRange('custom', '2026-12-30', { start: '2026-12-10', end: '2026-12-01' }),
    { start: '2026-12-01', end: '2026-12-10' },
  );
  assert.equal(rangeDays({ start: '2026-12-30', end: '2027-01-01' }), 3);
  assert.equal(periodLabel('month', { start: '2026-12-01', end: '2026-12-31' }, '2026-12-30'), '2026年12月');
  assert.equal(periodLabel('week', getPeriodRange('week', '2026-12-30'), '2026-12-30'), '2026年12月28日 – 2027年1月3日');
});

test('money helpers format, parse and round to cents', () => {
  assert.equal(formatMoney(123456), '¥1,234.56');
  assert.equal(formatMoney(-500), '¥-5.00');
  assert.equal(parseAmountToCents('￥1,234.56'), 123456);
  assert.equal(parseAmountToCents('38.8'), 3880);
  assert.ok(Number.isNaN(parseAmountToCents('')));
  assert.ok(Number.isNaN(parseAmountToCents('abc')));
  assert.equal(averagePerDay(10000, 3), 3333);
  assert.equal(averagePerDay(10000, 0), 0);
  assert.equal(formatCompactMoney(1234567), '¥1.2万');
});

test('category and platform grouping produces shares and sorted totals', () => {
  const byCategory = groupByCategory(TXNS, DEFAULT_CATEGORIES);
  assert.equal(byCategory[0].id, 'daily');
  assert.equal(byCategory[0].amountCents, 12800);
  assert.equal(byCategory.reduce((total, group) => total + group.amountCents, 0), sumCents(TXNS));
  assert.ok(Math.abs(byCategory.reduce((total, group) => total + group.share, 0) - 1) < 1e-9);

  const byPlatform = groupByPlatform(TXNS);
  assert.equal(byPlatform[0].id, 'bank');
  assert.equal(byPlatform.find((group) => group.id === 'wechat').count, 1);
});

test('budget tracks spend, remaining, percent and daily allowance', () => {
  const settings = { defaultBudget: 0, budgets: { '2026-12': 1000 } };
  const state = budgetState(TXNS, '2026-12', settings, new Date(2026, 11, 30, 16, 32));
  assert.equal(state.budgetCents, 100000);
  assert.equal(state.spentCents, 19030);
  assert.equal(state.remainingCents, 80970);
  assert.equal(state.percent, 0.1903);
  assert.equal(state.days, 31);
  assert.equal(state.daysLeft, 2);
  assert.equal(state.dailyAllowanceCents, 40485);
  assert.equal(state.source, 'month');
  assert.equal(budgetForMonth(settings, '2026-12'), 100000);
  assert.equal(budgetSource({ defaultBudget: 800, budgets: {} }, '2026-12'), 'default');
  assert.equal(budgetSource({ defaultBudget: 0, budgets: {} }, '2026-12'), 'none');

  const past = budgetState(TXNS, '2026-11', { defaultBudget: 600, budgets: {} }, new Date(2026, 11, 30));
  assert.equal(past.daysLeft, null);
  assert.equal(past.dailyAllowanceCents, 0);
  assert.equal(past.source, 'default');

  const over = budgetState(TXNS, '2026-12', { budgets: { '2026-12': 100 } }, new Date(2026, 11, 30));
  assert.ok(over.percent > 1);
  assert.ok(over.remainingCents < 0);
  assert.equal(over.dailyAllowanceCents, 0);
});

test('trend buckets aggregate by hour, day, week and month', () => {
  const dayTrend = buildTrend({ start: '2026-12-30', end: '2026-12-30' }, TXNS, 'day');
  assert.equal(dayTrend.length, 6);
  assert.equal(dayTrend.find((bucket) => bucket.label === '12–16').amountCents, 3650);
  assert.equal(dayTrend.find((bucket) => bucket.label === '16–20').amountCents, 12800);

  const monthTrend = buildTrend({ start: '2026-12-01', end: '2026-12-31' }, TXNS, 'month');
  assert.equal(monthTrend.length, 31);
  assert.equal(monthTrend[29].amountCents, 3650 + 12800);

  const yearTrend = buildTrend({ start: '2026-01-01', end: '2026-12-31' }, TXNS, 'year');
  assert.equal(yearTrend.length, 12);
  assert.equal(yearTrend[11].amountCents, 19030);
  assert.equal(yearTrend.reduce((total, bucket) => total + bucket.amountCents, 0), 23530);

  const customTrend = buildTrend({ start: '2026-12-28', end: '2026-12-30' }, TXNS, 'custom');
  assert.equal(customTrend.length, 3);
  assert.equal(customTrend[0].amountCents, 2580);
});

test('transactions sort newest first and group by day', () => {
  const sorted = sortTransactions(TXNS);
  assert.deepEqual(sorted.map((txn) => txn.id), ['c', 'b', 'a', 'd']);
  const grouped = groupTransactionsByDate(TXNS);
  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].date, '2026-12-30');
  assert.equal(grouped[0].totalCents, 16450);
  assert.equal(highestTransaction(TXNS).id, 'c');
});
