import { DEFAULT_CATEGORIES, PLATFORM_MAP } from './config.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function toISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function dateFromISO(iso) {
  const match = DATE_RE.exec(iso || '');
  if (!match) return new Date(NaN);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

export function isValidISODate(iso) {
  const date = dateFromISO(iso);
  if (Number.isNaN(date.getTime())) return false;
  return toISODate(date) === iso;
}

export function todayISO(now = new Date()) {
  return toISODate(now);
}

export function currentTime(now = new Date()) {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function monthKey(dateOrISO) {
  if (typeof dateOrISO === 'string') return dateOrISO.slice(0, 7);
  return `${dateOrISO.getFullYear()}-${pad2(dateOrISO.getMonth() + 1)}`;
}

export function addMonths(month, delta) {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1, 12);
  return monthKey(date);
}

export function addDays(iso, delta) {
  const date = dateFromISO(iso);
  date.setDate(date.getDate() + delta);
  return toISODate(date);
}

export function daysInMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber, 0).getDate();
}

export function monthRange(month) {
  return {
    start: `${month}-01`,
    end: `${month}-${pad2(daysInMonth(month))}`,
  };
}

export function yearRange(year) {
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

export function startOfWeek(iso) {
  const date = dateFromISO(iso);
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return toISODate(date);
}

export function endOfWeek(iso) {
  return addDays(startOfWeek(iso), 6);
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekdayCN(iso) {
  return WEEKDAYS[dateFromISO(iso).getDay()] || '';
}

export function formatDateCN(iso, withWeekday = false) {
  if (!isValidISODate(iso)) return '';
  const date = dateFromISO(iso);
  const base = `${date.getMonth() + 1}月${date.getDate()}日`;
  return withWeekday ? `${base} ${weekdayCN(iso)}` : base;
}

export function formatDateShort(iso) {
  if (!isValidISODate(iso)) return '';
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

export function formatMonthCN(month) {
  const [year, number] = month.split('-').map(Number);
  return `${year}年${number}月`;
}

export function getPeriodRange(period, anchorISO, custom = {}) {
  if (period === 'day') return { start: anchorISO, end: anchorISO };
  if (period === 'week') return { start: startOfWeek(anchorISO), end: endOfWeek(anchorISO) };
  if (period === 'month') return monthRange(monthKey(anchorISO));
  if (period === 'year') return yearRange(anchorISO.slice(0, 4));
  if (period === 'custom') {
    const start = isValidISODate(custom.start) ? custom.start : monthRange(monthKey(anchorISO)).start;
    const end = isValidISODate(custom.end) ? custom.end : monthRange(monthKey(anchorISO)).end;
    return start <= end ? { start, end } : { start: end, end: start };
  }
  return monthRange(monthKey(anchorISO));
}

export function periodLabel(period, range, anchorISO) {
  if (period === 'day') return formatDateCN(anchorISO, true);
  if (period === 'week') {
    const start = dateFromISO(range.start);
    const end = dateFromISO(range.end);
    if (start.getFullYear() !== end.getFullYear()) {
      return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 – ${end.getFullYear()}年${end.getMonth() + 1}月${end.getDate()}日`;
    }
    return `${start.getMonth() + 1}月${start.getDate()}日 – ${end.getMonth() + 1}月${end.getDate()}日`;
  }
  if (period === 'month') return formatMonthCN(monthKey(anchorISO));
  if (period === 'year') return `${anchorISO.slice(0, 4)}年`;
  if (period === 'custom') {
    return range.start === range.end
      ? formatDateCN(range.start, true)
      : `${formatDateShort(range.start)} – ${formatDateShort(range.end)}`;
  }
  return '';
}

export function rangeDays(range) {
  const start = dateFromISO(range.start);
  const end = dateFromISO(range.end);
  return Math.max(1, Math.round((end - start) / 86400000) + 1);
}

export function periodCaption(period, range) {
  const days = rangeDays(range);
  if (period === 'day') return '当日';
  if (period === 'week') return '本周';
  if (period === 'month') return '本月';
  if (period === 'year') return '本年';
  return `共 ${days} 天`;
}

export function filterTransactions(transactions, start, end) {
  return transactions.filter((txn) => txn.date >= start && txn.date <= end);
}

export function sumCents(transactions) {
  return transactions.reduce((total, txn) => total + txn.amountCents, 0);
}

export function formatMoney(cents, options = {}) {
  const { symbol = true, trimZero = false } = options;
  const value = (Number(cents) || 0) / 100;
  const formatter = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: trimZero ? 0 : 2,
    maximumFractionDigits: trimZero ? 0 : 2,
  });
  return `${symbol ? '¥' : ''}${formatter.format(value)}`;
}

export function formatMoneyOnly(cents) {
  return formatMoney(cents, { symbol: false });
}

export function formatCompactMoney(cents) {
  const value = (Number(cents) || 0) / 100;
  if (Math.abs(value) >= 10000) return `¥${(value / 10000).toFixed(value % 10000 === 0 ? 0 : 1)}万`;
  if (Math.abs(value) >= 1000) return `¥${(value / 1000).toFixed(1)}k`;
  return `¥${Math.round(value)}`;
}

export function parseAmountToCents(input) {
  const cleaned = String(input ?? '').replace(/[^\d.,-]/g, '').replace(/,/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return NaN;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return NaN;
  return Math.round(value * 100);
}

export function centsToInput(cents) {
  if (!Number.isFinite(cents)) return '';
  return (cents / 100).toFixed(2).replace(/\.00$/, '');
}

export function averagePerDay(totalCents, days) {
  return days > 0 ? Math.round(totalCents / days) : 0;
}

export function categoryMap(categories = DEFAULT_CATEGORIES) {
  return Object.fromEntries(categories.map((category) => [category.id, category]));
}

export function getCategory(categories, id) {
  const found = categories.find((category) => category.id === id);
  if (found) return found;
  return categories.find((category) => category.id === 'other') || {
    id: 'other',
    name: '其他',
    icon: 'dots',
    color: '#7c8177',
  };
}

export function groupByCategory(transactions, categories) {
  const colors = categoryMap(categories);
  const groups = new Map();
  for (const txn of transactions) {
    const category = getCategory(categories, txn.categoryId);
    const current = groups.get(category.id) || {
      id: category.id,
      name: category.name,
      icon: category.icon,
      color: category.color || colors[category.id]?.color || '#7c8177',
      amountCents: 0,
      count: 0,
    };
    current.amountCents += txn.amountCents;
    current.count += 1;
    groups.set(category.id, current);
  }
  const total = sumCents(transactions);
  return [...groups.values()]
    .sort((a, b) => b.amountCents - a.amountCents)
    .map((group) => ({
      ...group,
      share: total > 0 ? group.amountCents / total : 0,
    }));
}

export function groupByPlatform(transactions) {
  const groups = new Map();
  for (const txn of transactions) {
    const platform = PLATFORM_MAP[txn.platform] || PLATFORM_MAP.other;
    const current = groups.get(platform.id) || {
      id: platform.id,
      name: platform.name,
      color: platform.color,
      amountCents: 0,
      count: 0,
    };
    current.amountCents += txn.amountCents;
    current.count += 1;
    groups.set(platform.id, current);
  }
  const total = sumCents(transactions);
  return [...groups.values()]
    .sort((a, b) => b.amountCents - a.amountCents)
    .map((group) => ({
      ...group,
      share: total > 0 ? group.amountCents / total : 0,
    }));
}

export function buildTrend(range, transactions, period) {
  const days = rangeDays(range);
  if (period === 'day') {
    const buckets = [
      { label: '0–4', startHour: 0, endHour: 4 },
      { label: '4–8', startHour: 4, endHour: 8 },
      { label: '8–12', startHour: 8, endHour: 12 },
      { label: '12–16', startHour: 12, endHour: 16 },
      { label: '16–20', startHour: 16, endHour: 20 },
      { label: '20–24', startHour: 20, endHour: 24 },
    ];
    return buckets.map((bucket) => {
      const amountCents = transactions.reduce((sum, txn) => {
        const hour = Number((txn.time || '00:00').slice(0, 2));
        return hour >= bucket.startHour && hour < bucket.endHour ? sum + txn.amountCents : sum;
      }, 0);
      return { label: bucket.label, caption: '', amountCents };
    });
  }

  const useMonthly = period === 'year' || (period === 'custom' && days > 180);
  if (useMonthly) {
    const startMonth = monthKey(range.start);
    const endMonth = monthKey(range.end);
    const buckets = [];
    let month = startMonth;
    while (month <= endMonth) {
      buckets.push({ label: `${Number(month.slice(5, 7))}月`, caption: month.slice(0, 4), amountCents: 0, key: month });
      month = addMonths(month, 1);
    }
    for (const txn of transactions) {
      const bucket = buckets.find((item) => item.key === monthKey(txn.date));
      if (bucket) bucket.amountCents += txn.amountCents;
    }
    const labelEvery = buckets.length > 12 ? 3 : 1;
    return buckets.map((bucket, index) => ({
      ...bucket,
      showLabel: index % labelEvery === 0 || index === buckets.length - 1,
    }));
  }

  const useWeekly = period === 'custom' && days > 31;
  if (useWeekly) {
    const buckets = [];
    let cursor = startOfWeek(range.start);
    while (cursor <= range.end) {
      buckets.push({ label: formatDateShort(cursor), caption: '', amountCents: 0, start: cursor, end: addDays(cursor, 6) });
      cursor = addDays(cursor, 7);
    }
    for (const txn of transactions) {
      const bucket = buckets.find((item) => txn.date >= item.start && txn.date <= item.end);
      if (bucket) bucket.amountCents += txn.amountCents;
    }
    return buckets.map((bucket, index) => ({
      ...bucket,
      showLabel: index % 2 === 0 || index === buckets.length - 1,
    }));
  }

  const buckets = [];
  let cursor = range.start;
  while (cursor <= range.end) {
    buckets.push({ label: String(Number(cursor.slice(8, 10))), caption: '', amountCents: 0, date: cursor });
    cursor = addDays(cursor, 1);
  }
  for (const txn of transactions) {
    const bucket = buckets.find((item) => item.date === txn.date);
    if (bucket) bucket.amountCents += txn.amountCents;
  }
  const labelEvery = buckets.length > 16 ? Math.ceil(buckets.length / 8) : 1;
  return buckets.map((bucket, index) => ({
    ...bucket,
    showLabel: index % labelEvery === 0 || index === buckets.length - 1,
  }));
}

export function monthTransactions(transactions, month) {
  const range = monthRange(month);
  return filterTransactions(transactions, range.start, range.end);
}

export function budgetForMonth(settings, month) {
  const override = settings?.budgets?.[month];
  const value = Number(override ?? settings?.defaultBudget ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

export function budgetSource(settings, month) {
  if (settings?.budgets && Object.prototype.hasOwnProperty.call(settings.budgets, month)) {
    return 'month';
  }
  if (Number(settings?.defaultBudget) > 0) return 'default';
  return 'none';
}

export function budgetState(transactions, month, settings, now = new Date()) {
  const budgetCents = budgetForMonth(settings, month);
  const spentCents = sumCents(monthTransactions(transactions, month));
  const remainingCents = budgetCents - spentCents;
  const percent = budgetCents > 0 ? spentCents / budgetCents : 0;
  const days = daysInMonth(month);
  const nowMonth = monthKey(now);
  let daysLeft = null;
  if (month === nowMonth) {
    daysLeft = Math.max(1, days - now.getDate() + 1);
  }
  const dailyAllowanceCents = budgetCents > 0 && daysLeft ? Math.max(0, Math.round(remainingCents / daysLeft)) : 0;
  return {
    budgetCents,
    spentCents,
    remainingCents,
    percent,
    days,
    daysLeft,
    dailyAllowanceCents,
    source: budgetSource(settings, month),
  };
}

export function highestTransaction(transactions) {
  return transactions.reduce((highest, txn) => {
    if (!highest || txn.amountCents > highest.amountCents) return txn;
    return highest;
  }, null);
}

export function sortTransactions(transactions) {
  return [...transactions].sort((a, b) => {
    const left = `${a.date} ${a.time || '00:00'}`;
    const right = `${b.date} ${b.time || '00:00'}`;
    if (left !== right) return right.localeCompare(left);
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

export function groupTransactionsByDate(transactions) {
  const sorted = sortTransactions(transactions);
  const groups = [];
  for (const txn of sorted) {
    let group = groups[groups.length - 1];
    if (!group || group.date !== txn.date) {
      group = { date: txn.date, transactions: [], totalCents: 0 };
      groups.push(group);
    }
    group.transactions.push(txn);
    group.totalCents += txn.amountCents;
  }
  return groups;
}
