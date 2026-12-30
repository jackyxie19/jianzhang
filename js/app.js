import {
  APP_NAME,
  APP_VERSION,
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  PLATFORMS,
  PLATFORM_MAP,
} from './config.js';
import * as store from './store.js';
import { icon } from './icons.js';
import * as M from './model.js';
import { parsePaymentText, suggestCategory } from './parse.js';
import { donutChart, platformBar, platformLegend, trendChart } from './charts.js';
import { recognizeScreenshot } from './ocr.js';

const appEl = document.getElementById('app');
const topbar = document.getElementById('topbar');
const view = document.getElementById('view');
const bottomNav = document.getElementById('bottom-nav');
const fab = document.getElementById('fab');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');
const onboardingRoot = document.getElementById('onboarding-root');

const bootDate = new Date();
const ui = {
  tab: store.getData().settings.lastTab || 'home',
  month: M.monthKey(bootDate),
  stats: {
    period: 'month',
    anchor: M.todayISO(bootDate),
    customStart: M.monthRange(M.monthKey(bootDate)).start,
    customEnd: M.monthRange(M.monthKey(bootDate)).end,
  },
  filters: { category: 'all', platform: 'all', query: '' },
};

const PERIODS = [
  { id: 'day', label: '日' },
  { id: 'week', label: '周' },
  { id: 'month', label: '月' },
  { id: 'year', label: '年' },
  { id: 'custom', label: '自定义' },
];

let activeSheet = null;
let lastSheetFocus = null;
let toastTimer = null;
let onboardingOpen = false;

function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function attr(value) {
  return escapeHTML(value);
}

function isStandalone() {
  return window.navigator.standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches
    || window.matchMedia?.('(display-mode: fullscreen)').matches;
}

function isIOS() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isWeChat() {
  return /MicroMessenger/i.test(navigator.userAgent);
}

function isCoarsePointer() {
  return window.matchMedia?.('(pointer: coarse)').matches;
}

function categoryOf(categoryId) {
  return M.getCategory(store.getData().categories, categoryId);
}

function platformOf(platformId) {
  return PLATFORM_MAP[platformId] || PLATFORM_MAP.other;
}

function categoryStyle(category) {
  return `background:${category.color}1f;color:${category.color}`;
}

function hasActiveFilters() {
  return ui.filters.category !== 'all' || ui.filters.platform !== 'all' || ui.filters.query.trim() !== '';
}

function applyFilters(transactions) {
  const category = ui.filters.category;
  const platform = ui.filters.platform;
  const query = ui.filters.query.trim().toLowerCase();
  return transactions.filter((txn) => {
    if (category !== 'all' && txn.categoryId !== category) return false;
    if (platform !== 'all' && txn.platform !== platform) return false;
    if (query) {
      const haystack = [
        txn.merchant,
        categoryOf(txn.categoryId).name,
        platformOf(txn.platform).name,
        txn.platform,
        txn.date,
        M.formatMoney(txn.amountCents),
      ].join(' ').toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

// ─────────────────────────────────────────────
// Chrome
// ─────────────────────────────────────────────

function renderTopbar() {
  topbar.innerHTML = `
    <div class="topbar-inner">
      <button class="brand" type="button" data-action="go-home" aria-label="回到简账首页">
        <span class="brand-mark" aria-hidden="true">简</span>
        <span class="brand-copy">
          <strong>${APP_NAME}</strong>
          <small>LOCAL LEDGER</small>
        </span>
      </button>
      <button class="topbar-button" type="button" data-action="open-settings" aria-label="打开设置">
        ${icon('settings')}
      </button>
    </div>
  `;
}

function renderBottomNav() {
  const items = [
    { id: 'home', label: '明细', icon: 'receipt' },
    { id: 'stats', label: '统计', icon: 'chart' },
    { id: 'budget', label: '预算', icon: 'target' },
  ];
  bottomNav.innerHTML = items.map((item) => `
    <button class="nav-item ${ui.tab === item.id ? 'is-active' : ''}" type="button" data-action="switch-tab" data-tab="${item.id}" ${ui.tab === item.id ? 'aria-current="page"' : ''}>
      ${icon(item.icon)}
      <span>${item.label}</span>
    </button>
  `).join('');
}

function renderFab() {
  fab.innerHTML = `${icon('plus')}<span class="fab-label">记一笔</span>`;
  fab.setAttribute('aria-label', '记一笔');
}

// ─────────────────────────────────────────────
// Home
// ─────────────────────────────────────────────

function transactionRow(txn) {
  const category = categoryOf(txn.categoryId);
  const platform = platformOf(txn.platform);
  return `
    <button class="txn-row" type="button" data-action="open-transaction" data-id="${attr(txn.id)}">
      <span class="txn-icon" style="${categoryStyle(category)}">${icon(category.icon)}</span>
      <span class="txn-main">
        <span class="txn-name">${escapeHTML(txn.merchant || category.name)}</span>
        <span class="txn-meta">${escapeHTML(category.name)} · ${escapeHTML(platform.short)} · ${escapeHTML(txn.time || '')}</span>
      </span>
      <span class="txn-amount">−${M.formatMoney(txn.amountCents)}</span>
    </button>
  `;
}

function activeFilterChips() {
  if (!hasActiveFilters()) return '';
  const chips = [];
  if (ui.filters.category !== 'all') {
    const category = categoryOf(ui.filters.category);
    chips.push(`<button class="filter-chip" type="button" data-action="remove-filter" data-filter="category">${icon('close')}${escapeHTML(category.name)}</button>`);
  }
  if (ui.filters.platform !== 'all') {
    chips.push(`<button class="filter-chip" type="button" data-action="remove-filter" data-filter="platform">${icon('close')}${escapeHTML(platformOf(ui.filters.platform).short)}</button>`);
  }
  if (ui.filters.query.trim()) {
    chips.push(`<button class="filter-chip" type="button" data-action="remove-filter" data-filter="query">${icon('close')}“${escapeHTML(ui.filters.query.trim())}”</button>`);
  }
  return `
    <div class="active-filters">
      <span class="active-filters-label">筛选</span>
      ${chips.join('')}
      <button class="text-button" type="button" data-action="clear-filter">清除</button>
    </div>
  `;
}

function budgetCardHTML(month, state) {
  if (state.budgetCents <= 0) {
    return `
      <button class="budget-card budget-card-empty" type="button" data-action="open-budget">
        <span class="budget-card-top">
          <span class="eyebrow">MONTHLY TARGET</span>
          ${icon('arrow-right')}
        </span>
        <span class="budget-empty-title">给这个月定个目标</span>
        <span class="budget-empty-sub">设好金额后，这里会显示还剩多少。</span>
      </button>
    `;
  }
  const over = state.remainingCents < 0;
  const percent = Math.max(0, Math.min(100, state.percent * 100));
  const remaining = Math.abs(state.remainingCents);
  return `
    <button class="budget-card ${over ? 'is-over' : ''}" type="button" data-action="open-budget">
      <span class="budget-card-top">
        <span class="eyebrow">${over ? 'OVER BUDGET' : 'ABLE TO SPEND'}</span>
        <span class="budget-card-link">${icon('arrow-right')}</span>
      </span>
      <span class="budget-card-main">
        <span>
          <span class="budget-card-label">${over ? '已超出预算' : '剩余可用'}</span>
          <strong class="budget-card-value">${M.formatMoney(remaining)}</strong>
        </span>
        <span class="budget-mini-percent">${Math.round(state.percent * 100)}%</span>
      </span>
      <span class="progress-track budget-card-progress"><span class="progress-fill ${over ? 'is-over' : ''}" style="width:${percent}%"></span></span>
      <span class="budget-card-meta">
        <span>目标 ${M.formatMoney(state.budgetCents)}</span>
        <span>已用 ${M.formatMoney(state.spentCents)}</span>
      </span>
    </button>
  `;
}

function renderHome() {
  const data = store.getData();
  const monthTxns = M.monthTransactions(data.transactions, ui.month);
  const totalCents = M.sumCents(monthTxns);
  const budget = M.budgetState(data.transactions, ui.month, data.settings, new Date());
  const filteredTxns = applyFilters(monthTxns);
  const groups = M.groupTransactionsByDate(filteredTxns);
  const today = new Date();
  const currentMonth = M.monthKey(today);
  const isCurrent = ui.month === currentMonth;
  const monthDays = M.monthRange(ui.month);
  const averageDays = isCurrent ? today.getDate() : M.daysInMonth(ui.month);
  const average = M.averagePerDay(totalCents, averageDays);
  const filtersOn = hasActiveFilters();
  const filterCount = Number(ui.filters.category !== 'all') + Number(ui.filters.platform !== 'all') + Number(ui.filters.query.trim() !== '');
  const isFuture = ui.month > currentMonth;

  let listHTML = '';
  if (filteredTxns.length === 0) {
    if (monthTxns.length === 0 && !filtersOn) {
      listHTML = `
        <div class="empty-state">
          <div class="empty-icon">${icon('receipt')}</div>
          <h3>${isFuture ? '未来还没有账单' : '这个月还是空白'}</h3>
          <p>${isFuture ? '可以先记一笔，或者回到本月。' : '拍一张支付截图，或者手动记下第一笔。'}</p>
          <div class="empty-actions">
            <button class="button button-primary" type="button" data-action="open-add">${icon('plus')}记第一笔</button>
            <button class="button button-secondary" type="button" data-action="add-from-screenshot">${icon('image')}识别支付截图</button>
          </div>
          <button class="text-button" type="button" data-action="go-current-month">回到本月</button>
        </div>
      `;
    } else {
      listHTML = `
        <div class="empty-state empty-state-compact">
          <div class="empty-icon">${icon('search')}</div>
          <h3>没有匹配的账单</h3>
          <p>换个筛选条件试试。</p>
          <button class="button button-secondary" type="button" data-action="clear-filter">清除筛选</button>
        </div>
      `;
    }
  } else {
    listHTML = groups.map((group) => `
      <section class="day-group">
        <header class="day-head">
          <h3>${M.formatDateCN(group.date, true)}</h3>
          <span>${M.formatMoney(group.totalCents)}</span>
        </header>
        <div class="txn-list">${group.transactions.map(transactionRow).join('')}</div>
      </section>
    `).join('');
  }

  view.innerHTML = `
    <section class="hero-panel">
      <div class="month-switcher">
        <button class="month-arrow" type="button" data-action="home-prev-month" aria-label="上一个月">${icon('chevron-left')}</button>
        <span class="month-switcher-label">${M.formatMonthCN(ui.month)}</span>
        <button class="month-arrow" type="button" data-action="home-next-month" aria-label="下一个月">${icon('chevron-right')}</button>
      </div>
      <p class="hero-kicker">${isCurrent ? '本月支出' : isFuture ? '未来支出' : '该月支出'}</p>
      <h1 class="hero-total">${M.formatMoney(totalCents)}</h1>
      <div class="hero-meta">
        <span>${monthTxns.length} 笔记录</span>
        <span class="meta-dot">·</span>
        <span>日均 ${M.formatMoney(average)}</span>
      </div>
    </section>

    <div class="home-content">
      ${budgetCardHTML(ui.month, budget)}

      <div class="section-head">
        <div>
          <span class="eyebrow">DETAILS</span>
          <h2>${isCurrent ? '本月明细' : '月度明细'}</h2>
        </div>
        <button class="filter-button" type="button" data-action="open-filter" aria-label="筛选明细">
          ${icon('filter')}
          <span>筛选</span>
          ${filterCount ? `<span class="count-badge">${filterCount}</span>` : ''}
        </button>
      </div>

      ${activeFilterChips()}
      ${listHTML}

      <footer class="view-footer">
        <span>${APP_NAME} · 数据只在这台手机上</span>
      </footer>
    </div>
  `;
}

// ─────────────────────────────────────────────
// Stats
// ─────────────────────────────────────────────

function categoryBreakdown(groups) {
  return groups.map((group) => {
    const percent = Math.max(0, Math.min(100, group.share * 100));
    return `
      <div class="category-row">
        <span class="category-row-icon" style="${categoryStyle(group)}">${icon(group.icon)}</span>
        <div class="category-row-main">
          <div class="category-row-top">
            <span class="category-row-name">${escapeHTML(group.name)}</span>
            <span class="category-row-amount">${M.formatMoney(group.amountCents)}</span>
          </div>
          <div class="category-row-bottom">
            <span class="progress-track category-progress"><span class="progress-fill" style="width:${percent}%"></span></span>
            <span class="category-row-meta">${group.count} 笔 · ${Math.round(percent)}%</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderStats() {
  const period = ui.stats.period;
  const range = M.getPeriodRange(period, ui.stats.anchor, {
    start: ui.stats.customStart,
    end: ui.stats.customEnd,
  });
  const label = M.periodLabel(period, range, ui.stats.anchor);
  const transactions = M.filterTransactions(store.getData().transactions, range.start, range.end);
  const totalCents = M.sumCents(transactions);
  const days = M.rangeDays(range);
  const average = M.averagePerDay(totalCents, days);
  const groups = M.groupByCategory(transactions, store.getData().categories);
  const platforms = M.groupByPlatform(transactions);
  const buckets = M.buildTrend(range, transactions, period);
  const isCustom = period === 'custom';
  const rangeCaption = `${M.formatDateCN(range.start)} – ${M.formatDateCN(range.end)}`;
  const trendMax = Math.max(0, ...buckets.map((bucket) => bucket.amountCents));
  const initialCaption = trendMax > 0
    ? '点一根柱子，看看那一段花了多少。'
    : '这段时间还没有支出。';

  view.innerHTML = `
    <div class="page-head">
      <div>
        <span class="eyebrow">INSIGHTS</span>
        <h1>统计</h1>
      </div>
      <span class="page-head-note">按商品类型看得更清楚</span>
    </div>

    <div class="period-tabs" role="tablist" aria-label="统计周期">
      ${PERIODS.map((item) => `
        <button class="period-tab ${item.id === period ? 'is-active' : ''}" type="button" role="tab" aria-selected="${item.id === period}" data-action="set-period" data-period="${item.id}">${item.label}</button>
      `).join('')}
    </div>

    <div class="range-bar">
      ${isCustom ? '' : `<button class="range-arrow" type="button" data-action="stats-prev" aria-label="上一个周期">${icon('chevron-left')}</button>`}
      <div class="range-main">
        <strong>${escapeHTML(label)}</strong>
        <span>${rangeCaption} · ${days} 天</span>
      </div>
      ${isCustom ? '' : `<button class="range-arrow" type="button" data-action="stats-next" aria-label="下一个周期">${icon('chevron-right')}</button>`}
    </div>

    ${isCustom ? `
      <div class="custom-range">
        <label class="field field-compact">
          <span>开始日期</span>
          <input type="date" value="${range.start}" data-range-input="start" max="9999-12-31">
        </label>
        <span class="range-dash">至</span>
        <label class="field field-compact">
          <span>结束日期</span>
          <input type="date" value="${range.end}" data-range-input="end" max="9999-12-31">
        </label>
      </div>
    ` : ''}

    <section class="summary-card">
      <div class="summary-main">
        <span class="summary-label">总支出</span>
        <strong class="summary-value">${M.formatMoney(totalCents)}</strong>
      </div>
      <div class="summary-side">
        <div><span>笔数</span><strong>${transactions.length}</strong></div>
        <div><span>日均</span><strong>${M.formatMoney(average)}</strong></div>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">BY CATEGORY</span>
          <h2>钱花在哪里</h2>
        </div>
        <span class="card-note">${groups.length ? `${groups.length} 个类型` : ''}</span>
      </div>
      ${groups.length ? `
        <div class="donut-layout">
          ${donutChart(groups, totalCents)}
          <div class="donut-side-note">
            <span class="donut-side-label">最大支出</span>
            <strong>${escapeHTML(groups[0].name)}</strong>
            <span>${Math.round(groups[0].share * 100)}%</span>
          </div>
        </div>
        <div class="category-breakdown">${categoryBreakdown(groups)}</div>
      ` : `<div class="chart-empty">还没有支出记录。</div>`}
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">RHYTHM</span>
          <h2>支出节奏</h2>
        </div>
        <span class="card-note">${buckets.length} 个时间段</span>
      </div>
      ${trendMax > 0 ? trendChart(buckets) : `<div class="chart-empty">这段时间还没有可画的柱子。</div>`}
      <div class="chart-caption" id="chart-caption">${initialCaption}</div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">BY PLATFORM</span>
          <h2>支付平台</h2>
        </div>
        <span class="card-note">${transactions.length} 笔</span>
      </div>
      ${platforms.length ? `
        ${platformBar(platforms)}
        <div class="platform-list">${platformLegend(platforms)}</div>
      ` : `<div class="chart-empty">还没有支付记录。</div>`}
    </section>

    <footer class="view-footer"><span>统计范围：${escapeHTML(rangeCaption)}</span></footer>
  `;
}

// ─────────────────────────────────────────────
// Budget
// ─────────────────────────────────────────────

function budgetRing(percent, over) {
  const clamped = Math.max(0, Math.min(100, percent));
  return `
    <div class="budget-ring ${over ? 'is-over' : ''}" style="--ring-percent:${clamped.toFixed(1)}%">
      <div class="budget-ring-inner">
        <strong>${Math.round(percent)}%</strong>
        <span>已用</span>
      </div>
    </div>
  `;
}

function renderBudget() {
  const data = store.getData();
  const state = M.budgetState(data.transactions, ui.month, data.settings, new Date());
  const currentMonth = M.monthKey(new Date());
  const isCurrent = ui.month === currentMonth;
  const isPast = ui.month < currentMonth;
  const isFuture = ui.month > currentMonth;
  const over = state.remainingCents < 0;
  const percent = Math.max(0, state.percent * 100);
  const remaining = Math.abs(state.remainingCents);
  const monthRange = M.monthRange(ui.month);
  const dailyText = isCurrent && state.daysLeft
    ? `每天还可用 ${M.formatMoney(state.dailyAllowanceCents)}`
    : isPast ? '这个月已经结束' : isFuture ? '这个月还没开始' : '';
  const sourceText = state.source === 'month'
    ? '仅这个月单独设置'
    : state.source === 'default' ? '每月默认目标' : '';

  let content = '';
  if (state.budgetCents <= 0) {
    content = `
      <section class="budget-empty-card">
        <div class="budget-empty-icon">${icon('target')}</div>
        <span class="eyebrow">A QUIET TARGET</span>
        <h2>${isCurrent ? '这个月还没有目标' : '这个月没有设置目标'}</h2>
        <p>先定一个金额，简账会帮你算出剩余和每天可以花多少。</p>
        <div class="budget-empty-spent">
          <span>已支出</span>
          <strong>${M.formatMoney(state.spentCents)}</strong>
        </div>
        <button class="button button-primary button-wide" type="button" data-action="edit-budget">${icon('target')}设置月目标</button>
      </section>
    `;
  } else {
    content = `
      <section class="budget-hero-card ${over ? 'is-over' : ''}">
        <div class="budget-hero-top">
          <div class="budget-hero-copy">
            <span class="eyebrow">${over ? 'OVER TARGET' : 'REMAINING'}</span>
            <span class="budget-hero-label">${over ? '已超出预算' : '剩余可用'}</span>
            <strong class="budget-hero-value">${M.formatMoney(remaining)}</strong>
            <span class="budget-hero-sub">目标 ${M.formatMoney(state.budgetCents)} · ${escapeHTML(sourceText)}</span>
          </div>
          ${budgetRing(percent, over)}
        </div>
        <div class="progress-track budget-hero-progress"><span class="progress-fill ${over ? 'is-over' : ''}" style="width:${Math.max(0, Math.min(100, percent))}%"></span></div>
        <div class="budget-facts">
          <div>
            <span>已支出</span>
            <strong>${M.formatMoney(state.spentCents)}</strong>
          </div>
          <div>
            <span>剩余</span>
            <strong class="${over ? 'is-over-text' : ''}">${over ? '−' : ''}${M.formatMoney(remaining)}</strong>
          </div>
          <div>
            <span>${isCurrent ? '每天可用' : isPast ? '状态' : '状态'}</span>
            <strong>${isCurrent ? M.formatMoney(state.dailyAllowanceCents) : isPast ? '已结束' : '未开始'}</strong>
          </div>
        </div>
        <p class="budget-hero-note">${escapeHTML(dailyText)}</p>
        <div class="budget-actions">
          <button class="button button-secondary" type="button" data-action="edit-budget">${icon('pencil')}调整目标</button>
          ${state.source === 'month' ? `<button class="text-button text-danger" type="button" data-action="clear-budget">清除本月单独设置</button>` : ''}
        </div>
      </section>
    `;
  }

  view.innerHTML = `
    <div class="page-head">
      <div>
        <span class="eyebrow">A LITTLE PLAN</span>
        <h1>预算</h1>
      </div>
      <div class="month-switcher month-switcher-dark">
        <button class="month-arrow" type="button" data-action="budget-prev-month" aria-label="上一个月">${icon('chevron-left')}</button>
        <span class="month-switcher-label">${M.formatMonthCN(ui.month)}</span>
        <button class="month-arrow" type="button" data-action="budget-next-month" aria-label="下一个月">${icon('chevron-right')}</button>
      </div>
    </div>

    ${content}

    <section class="card quiet-card">
      <div class="quiet-card-icon">${icon('info')}</div>
      <div>
        <h2>预算是慢慢校准的</h2>
        <p>可以把每月默认目标设成一个大概的数，再单独调整某个月。目标不是限制，是让花钱更有数。</p>
      </div>
    </section>

    <div class="budget-month-strip">
      <span>${M.formatMonthCN(ui.month)}</span>
      <span>${monthRange.start.slice(5).replace('-', '/')} – ${monthRange.end.slice(5).replace('-', '/')}</span>
    </div>
    <footer class="view-footer"><span>${APP_NAME} · 预算只保存在本机</span></footer>
  `;
}

// ─────────────────────────────────────────────
// Sheets
// ─────────────────────────────────────────────

function openSheet(html, options = {}) {
  if (!activeSheet) lastSheetFocus = document.activeElement;
  modalRoot.innerHTML = `
    <div class="sheet-backdrop" data-close-sheet></div>
    ${html}
  `;
  const sheet = modalRoot.querySelector('.sheet');
  if (!sheet) return null;
  activeSheet = { sheet, options };
  document.documentElement.classList.add('sheet-open');
  document.body.classList.add('sheet-open');
  appEl.inert = true;
  appEl.setAttribute('aria-hidden', 'true');
  sheet.setAttribute('tabindex', '-1');
  requestAnimationFrame(() => {
    sheet.focus({ preventScroll: true });
  });
  return sheet;
}

function closeSheet() {
  if (!activeSheet) return;
  modalRoot.innerHTML = '';
  activeSheet = null;
  onboardingRoot.innerHTML = '';
  onboardingRoot.classList.remove('is-open');
  onboardingOpen = false;
  document.documentElement.classList.remove('sheet-open');
  document.body.classList.remove('sheet-open');
  appEl.inert = false;
  appEl.removeAttribute('aria-hidden');
  const focusTarget = lastSheetFocus;
  lastSheetFocus = null;
  if (focusTarget && typeof focusTarget.focus === 'function') {
    requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
  }
}

function closeOnboarding() {
  onboardingRoot.innerHTML = '';
  onboardingRoot.classList.remove('is-open');
  onboardingOpen = false;
  document.documentElement.classList.remove('sheet-open');
  document.body.classList.remove('sheet-open');
  appEl.inert = false;
  appEl.removeAttribute('aria-hidden');
}

function sheetHeader(title, subtitle, editing = false) {
  return `
    <header class="sheet-header">
      <div>
        <span class="sheet-eyebrow">${editing ? 'EDIT ENTRY' : 'NEW ENTRY'}</span>
        <h2 id="sheet-title">${escapeHTML(title)}</h2>
        ${subtitle ? `<p class="sheet-subtitle">${escapeHTML(subtitle)}</p>` : ''}
      </div>
      <button class="icon-button" type="button" data-close-sheet aria-label="关闭">${icon('close')}</button>
    </header>
  `;
}

function openAddSheet(options = {}) {
  const { transaction = null, ocr = false } = options;
  const editing = Boolean(transaction);
  const data = store.getData();
  const initialPlatform = transaction?.platform || data.settings.lastPlatform || 'wechat';
  const initialCategory = transaction?.categoryId || 'other';
  const initialDate = transaction?.date || M.todayISO(new Date());
  const initialTime = transaction?.time || M.currentTime(new Date());
  const initialSource = transaction?.source || 'manual';
  let formPlatform = initialPlatform;
  let formCategory = initialCategory;
  let formSource = initialSource;

  const platformChips = PLATFORMS.map((platform) => `
    <button class="platform-chip" type="button" data-platform="${platform.id}" aria-pressed="${platform.id === initialPlatform}">
      <span class="platform-chip-dot" style="background:${platform.color}"></span>
      <span>${escapeHTML(platform.short)}</span>
    </button>
  `).join('');

  const categoryTiles = data.categories.map((category) => `
    <button class="category-tile" type="button" data-category="${attr(category.id)}" aria-pressed="${category.id === initialCategory}">
      <span class="category-tile-icon" style="${categoryStyle(category)}">${icon(category.icon)}</span>
      <span class="category-tile-name">${escapeHTML(category.name)}</span>
    </button>
  `).join('');

  const sheet = openSheet(`
    <section class="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${sheetHeader(editing ? '修改这一笔' : '记一笔', editing ? '改动会立即保存到本机' : '手动记，或从支付截图、账单文字识别', editing)}
      <div class="sheet-body">
        <div class="ocr-status" id="ocr-status" hidden>
          <span class="spinner" aria-hidden="true"></span>
          <span id="ocr-status-text">准备识别</span>
          <span id="ocr-progress"></span>
        </div>

        <div class="recognize-panel">
          <div class="recognize-buttons">
            <button class="recognize-button" type="button" data-action="start-ocr">
              <span class="recognize-icon">${icon('image')}</span>
              <span><strong>识别截图</strong><small>从相册选支付截图</small></span>
            </button>
            <button class="recognize-button" type="button" data-action="toggle-text">
              <span class="recognize-icon">${icon('clipboard')}</span>
              <span><strong>粘贴文字</strong><small>账单 / 支付详情文字</small></span>
            </button>
          </div>
          <input class="visually-hidden" id="ocr-file" type="file" accept="image/*">
          <div class="text-panel" id="text-panel" hidden>
            <textarea id="payment-text" rows="5" placeholder="把支付成功页面、账单详情里的文字粘贴到这里。例如：&#10;支付成功&#10;星巴克 ￥28.00&#10;2026年12月30日 14:32"></textarea>
            <div class="text-panel-actions">
              <button class="button button-secondary button-small" type="button" data-action="read-clipboard">${icon('clipboard')}读取剪贴板</button>
              <button class="button button-primary button-small" type="button" data-action="parse-text">识别并填入</button>
            </div>
            <p class="smart-note">识别结果会先填入下面的表单，保存前由你核对。</p>
          </div>
        </div>

        <div class="form-section">
          <label class="field-label" for="amount-input">金额</label>
          <div class="amount-field">
            <span>¥</span>
            <input id="amount-input" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0.00" value="${transaction ? M.centsToInput(transaction.amountCents) : ''}">
          </div>
        </div>

        <div class="form-grid">
          <label class="field">
            <span>日期</span>
            <input id="date-input" type="date" value="${initialDate}">
          </label>
          <label class="field">
            <span>时间</span>
            <input id="time-input" type="time" value="${initialTime}">
          </label>
        </div>

        <div class="form-section">
          <span class="field-label">支付平台</span>
          <div class="chip-row" id="platform-chips">${platformChips}</div>
        </div>

        <div class="form-section">
          <div class="field-head">
            <span class="field-label">商品类型</span>
            <span class="auto-hint" id="category-hint">输入商户可自动归类</span>
          </div>
          <div class="category-grid" id="category-grid">${categoryTiles}</div>
        </div>

        <div class="form-section">
          <label class="field-label" for="merchant-input">商户 / 备注 <span class="optional">可选</span></label>
          <input class="text-input" id="merchant-input" type="text" maxlength="120" autocomplete="off" placeholder="例如：星巴克、地铁、房租" value="${transaction ? escapeHTML(transaction.merchant) : ''}">
        </div>

        <p class="smart-note form-note">${icon('info')}iOS 不允许 App 读取微信、支付宝的账单，所以不能后台静默自动记账。识别截图或粘贴文字可以少打字，但每次保存前仍需要你确认。</p>
      </div>
      <footer class="sheet-footer sheet-footer-split">
        ${editing ? `<button class="button button-danger-ghost" type="button" data-action="delete-transaction">${icon('trash')}删除</button>` : '<span></span>'}
        <button class="button button-primary" type="button" data-action="save-transaction">${editing ? '保存修改' : '记下这笔'}</button>
      </footer>
    </section>
  `, { type: 'transaction' });

  if (!sheet) return;

  const root = sheet;
  const amountInput = root.querySelector('#amount-input');
  const dateInput = root.querySelector('#date-input');
  const timeInput = root.querySelector('#time-input');
  const merchantInput = root.querySelector('#merchant-input');
  const textPanel = root.querySelector('#text-panel');
  const paymentText = root.querySelector('#payment-text');
  const ocrStatus = root.querySelector('#ocr-status');
  const ocrStatusText = root.querySelector('#ocr-status-text');
  const ocrProgress = root.querySelector('#ocr-progress');
  const ocrFile = root.querySelector('#ocr-file');
  const hint = root.querySelector('#category-hint');
  let categoryTouched = editing;
  let ocrBusy = false;

  function setPlatform(platformId) {
    formPlatform = platformId;
    root.querySelectorAll('[data-platform]').forEach((button) => {
      const selected = button.dataset.platform === platformId;
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  function setCategory(categoryId, manual = true) {
    if (manual) categoryTouched = true;
    formCategory = categoryId;
    root.querySelectorAll('[data-category]').forEach((button) => {
      const selected = button.dataset.category === categoryId;
      button.setAttribute('aria-pressed', String(selected));
    });
    if (manual) hint.textContent = '已手动选择';
  }

  function setSource(source) {
    formSource = source;
  }

  function setOCRBusy(busy) {
    ocrBusy = busy;
    root.querySelectorAll('[data-action="start-ocr"], [data-action="toggle-text"], [data-action="parse-text"], [data-action="read-clipboard"]').forEach((button) => {
      button.disabled = busy;
    });
  }

  function showOCRStatus(label, progress = null, error = false) {
    ocrStatus.hidden = false;
    ocrStatus.classList.toggle('is-error', error);
    ocrStatusText.textContent = label;
    ocrProgress.textContent = progress === null ? '' : `${Math.round(progress * 100)}%`;
  }

  function fillFromParsed(parsed, source) {
    if (parsed.amountCents !== null && parsed.amountCents !== undefined) {
      amountInput.value = M.centsToInput(parsed.amountCents);
    }
    if (parsed.date) dateInput.value = parsed.date;
    if (parsed.time) timeInput.value = parsed.time;
    if (parsed.platform) setPlatform(parsed.platform);
    if (parsed.categoryId) setCategory(parsed.categoryId, true);
    if (parsed.merchant) merchantInput.value = parsed.merchant;
    setSource(source);
    categoryTouched = true;
    hint.textContent = '已按识别内容归类';
    if (parsed.amountCents === null || parsed.amountCents === undefined) {
      hint.textContent = '没识别到金额，请手动填写';
    }
  }

  function showRawText(rawText, sourceLabel) {
    const oldDetails = root.querySelector('.ocr-raw');
    if (oldDetails) oldDetails.remove();
    if (!rawText) return;
    const detail = document.createElement('details');
    detail.className = 'ocr-raw';
    detail.innerHTML = `<summary>查看${escapeHTML(sourceLabel)}的识别原文</summary><pre>${escapeHTML(rawText.slice(0, 3000))}</pre>`;
    const panel = root.querySelector('.recognize-panel');
    panel.appendChild(detail);
  }

  function parseIntoForm(raw, source, label) {
    const parsed = parsePaymentText(raw, { categories: store.getData().categories });
    fillFromParsed(parsed, source);
    showRawText(raw, label);
    if (!parsed.amountCents) {
      showOCRStatus('识别到了文字，但没找到金额，请手动填写', null, true);
    } else if (!parsed.merchant) {
      showOCRStatus('已填入金额，请补上商户并按需要选择类型', null, true);
    } else {
      showOCRStatus('已填入表单，请核对后保存', null, false);
    }
    paymentText.value = '';
    textPanel.hidden = true;
  }

  async function startOCR() {
    if (ocrBusy) return;
    ocrFile.value = '';
    ocrFile.click();
  }

  ocrFile.addEventListener('change', async () => {
    const file = ocrFile.files?.[0];
    if (!file) return;
    setOCRBusy(true);
    showOCRStatus('正在优化截图', 0);
    try {
      const raw = await recognizeScreenshot(file, (progress) => {
        showOCRStatus(progress.label, progress.progress ?? null);
      });
      if (!raw || !raw.trim()) {
        setSource('screenshot');
        showOCRStatus('没有识别到文字，请手动填写', null, true);
        return;
      }
      parseIntoForm(raw, 'screenshot', '截图');
      setSource('screenshot');
    } catch (error) {
      console.warn(error);
      showOCRStatus(error.message || '识别失败，请手动填写', null, true);
    } finally {
      setOCRBusy(false);
    }
  });

  merchantInput.addEventListener('input', () => {
    if (categoryTouched) return;
    const text = merchantInput.value.trim();
    if (!text) return;
    const suggestion = suggestCategory(text, text, store.getData().categories);
    if (suggestion !== 'other') {
      setCategory(suggestion, false);
      hint.textContent = `已自动归类为「${categoryOf(suggestion).name}」`;
    }
  });

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-platform], [data-category], [data-action]');
    if (!target) return;
    if (target.dataset.platform) {
      if (!ocrBusy) setPlatform(target.dataset.platform);
      return;
    }
    if (target.dataset.category) {
      if (!ocrBusy) setCategory(target.dataset.category, true);
      return;
    }
    const action = target.dataset.action;
    if (!action) return;
    const actions = {
      'start-ocr': startOCR,
      'toggle-text': () => {
        textPanel.hidden = !textPanel.hidden;
        if (!textPanel.hidden) paymentText.focus();
      },
      'read-clipboard': async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (!text || !text.trim()) throw new Error('剪贴板里没有文字');
          paymentText.value = text;
          paymentText.focus();
        } catch (error) {
          showOCRStatus('读取剪贴板失败，请长按输入框手动粘贴', null, true);
        }
      },
      'parse-text': () => {
        const raw = paymentText.value.trim();
        if (!raw) {
          showOCRStatus('请先粘贴支付账单文字', null, true);
          return;
        }
        parseIntoForm(raw, 'text', '文字');
      },
      'save-transaction': () => {
        const amount = M.parseAmountToCents(amountInput.value);
        if (!Number.isFinite(amount) || amount <= 0) {
          amountInput.classList.add('is-invalid');
          amountInput.focus();
          showToast('请填写正确的金额');
          return;
        }
        const date = dateInput.value;
        if (!M.isValidISODate(date)) {
          dateInput.classList.add('is-invalid');
          dateInput.focus();
          showToast('请选择日期');
          return;
        }
        const time = timeInput.value || M.currentTime(new Date());
        const payload = {
          amountCents: amount,
          date,
          time,
          platform: formPlatform,
          categoryId: formCategory,
          merchant: merchantInput.value.trim(),
          source: formSource,
        };
        try {
          let saved;
          if (editing) {
            saved = store.updateTransaction(transaction.id, payload);
          } else {
            saved = store.addTransaction(payload);
          }
          store.setLastPlatform(formPlatform);
          ui.month = M.monthKey(saved.date);
          ui.tab = 'home';
          store.setLastTab('home');
          closeSheet();
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
          showToast(editing ? '已保存修改' : '已记下这一笔');
        } catch (error) {
          showToast(error.message || '保存失败');
        }
      },
      'delete-transaction': () => {
        if (!editing) return;
        const removed = store.deleteTransaction(transaction.id);
        ui.month = M.monthKey(transaction.date);
        closeSheet();
        render();
        showToast('已删除这笔记录', {
          actionLabel: '撤销',
          duration: 6000,
          onAction: () => {
            store.restoreTransaction(removed);
            ui.month = M.monthKey(removed.date);
            render();
            showToast('已恢复');
          },
        });
      },
    };
    const handler = actions[action];
    if (handler) handler();
  });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      root.querySelector('[data-action="save-transaction"]')?.click();
    }
  });

  if (!isCoarsePointer() && !editing) {
    requestAnimationFrame(() => amountInput.focus({ preventScroll: true }));
  }

  if (ocr) {
    requestAnimationFrame(() => startOCR());
  }
}

// ─────────────────────────────────────────────
// Filter sheet
// ─────────────────────────────────────────────

function openFilterSheet() {
  const data = store.getData();
  const categories = data.categories.map((category) => `
    <button class="filter-option" type="button" data-filter-category="${attr(category.id)}" aria-pressed="${ui.filters.category === category.id}">
      <span class="filter-option-dot" style="background:${category.color}"></span>
      ${escapeHTML(category.name)}
    </button>
  `).join('');
  const platforms = PLATFORMS.map((platform) => `
    <button class="filter-option" type="button" data-filter-platform="${platform.id}" aria-pressed="${ui.filters.platform === platform.id}">
      <span class="filter-option-dot" style="background:${platform.color}"></span>
      ${escapeHTML(platform.short)}
    </button>
  `).join('');

  const sheet = openSheet(`
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-header">
        <div>
          <span class="sheet-eyebrow">FILTER</span>
          <h2 id="sheet-title">筛选明细</h2>
        </div>
        <button class="icon-button" type="button" data-close-sheet aria-label="关闭">${icon('close')}</button>
      </header>
      <div class="sheet-body">
        <div class="form-section">
          <label class="field-label" for="filter-search">搜索</label>
          <div class="search-field">${icon('search')}<input id="filter-search" type="search" enterkeyhint="search" placeholder="商户、类型、平台、金额" value="${escapeHTML(ui.filters.query)}"></div>
        </div>
        <div class="form-section">
          <span class="field-label">商品类型</span>
          <div class="filter-options" id="filter-categories">
            <button class="filter-option" type="button" data-filter-category="all" aria-pressed="${ui.filters.category === 'all'}">全部</button>
            ${categories}
          </div>
        </div>
        <div class="form-section">
          <span class="field-label">支付平台</span>
          <div class="filter-options" id="filter-platforms">
            <button class="filter-option" type="button" data-filter-platform="all" aria-pressed="${ui.filters.platform === 'all'}">全部</button>
            ${platforms}
          </div>
        </div>
      </div>
      <footer class="sheet-footer sheet-footer-split">
        <button class="text-button" type="button" data-action="clear-filter">清除全部</button>
        <button class="button button-primary" type="button" data-action="apply-filter">应用筛选</button>
      </footer>
    </section>
  `, { type: 'filter' });
  if (!sheet) return;

  let draftCategory = ui.filters.category;
  let draftPlatform = ui.filters.platform;
  const searchInput = sheet.querySelector('#filter-search');

  sheet.addEventListener('click', (event) => {
    const categoryButton = event.target.closest('[data-filter-category]');
    if (categoryButton) {
      draftCategory = categoryButton.dataset.filterCategory;
      sheet.querySelectorAll('[data-filter-category]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.filterCategory === draftCategory));
      });
      return;
    }
    const platformButton = event.target.closest('[data-filter-platform]');
    if (platformButton) {
      draftPlatform = platformButton.dataset.filterPlatform;
      sheet.querySelectorAll('[data-filter-platform]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.filterPlatform === draftPlatform));
      });
      return;
    }
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    if (actionButton.dataset.action === 'clear-filter') {
      draftCategory = 'all';
      draftPlatform = 'all';
      searchInput.value = '';
      sheet.querySelectorAll('[data-filter-category]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filterCategory === 'all')));
      sheet.querySelectorAll('[data-filter-platform]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filterPlatform === 'all')));
      return;
    }
    if (actionButton.dataset.action === 'apply-filter') {
      ui.filters = {
        category: draftCategory,
        platform: draftPlatform,
        query: searchInput.value.trim(),
      };
      closeSheet();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

// ─────────────────────────────────────────────
// Budget sheet
// ─────────────────────────────────────────────

function openBudgetSheet() {
  const data = store.getData();
  const state = M.budgetState(data.transactions, ui.month, data.settings, new Date());
  const source = state.source;
  const checked = source === 'default' || source === 'none';
  const sheet = openSheet(`
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-header">
        <div>
          <span class="sheet-eyebrow">MONTHLY TARGET</span>
          <h2 id="sheet-title">设置月目标</h2>
          <p class="sheet-subtitle">${M.formatMonthCN(ui.month)}</p>
        </div>
        <button class="icon-button" type="button" data-close-sheet aria-label="关闭">${icon('close')}</button>
      </header>
      <div class="sheet-body">
        <p class="sheet-intro">给这个月的支出定一个大概的量。简账不会替你决定该花多少，只负责把剩余算清楚。</p>
        <div class="form-section">
          <label class="field-label" for="budget-input">目标金额</label>
          <div class="amount-field">
            <span>¥</span>
            <input id="budget-input" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0.00" value="${state.budgetCents ? M.centsToInput(state.budgetCents) : ''}">
          </div>
        </div>
        <label class="choice-row">
          <input id="budget-default" type="checkbox" ${checked ? 'checked' : ''}>
          <span>
            <strong>以后每个月都使用这个目标</strong>
            <small>勾选后会成为默认月目标；某个月仍可单独调整。</small>
          </span>
        </label>
        <div class="sheet-tip">
          ${icon(source === 'month' ? 'calendar' : 'refresh')}
          <span>${source === 'month' ? '这个月已经单独设置过目标，本次修改只会影响这个月。' : '默认目标会用于还没有单独设置过的月份。'}</span>
        </div>
        ${source === 'month' ? `<button class="text-button text-danger" type="button" data-action="clear-budget">清除这个月的单独设置</button>` : ''}
      </div>
      <footer class="sheet-footer location-actions">
        <button class="button button-secondary" type="button" data-close-sheet>取消</button>
        <button class="button button-primary" type="button" data-action="save-budget">保存目标</button>
      </footer>
    </section>
  `, { type: 'budget' });
  if (!sheet) return;

  sheet.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    if (actionButton.dataset.action === 'clear-budget') {
      store.clearMonthBudget(ui.month);
      closeSheet();
      render();
      showToast('已清除这个月的单独目标');
      return;
    }
    if (actionButton.dataset.action === 'save-budget') {
      const input = sheet.querySelector('#budget-input');
      const amount = M.parseAmountToCents(input.value);
      if (!Number.isFinite(amount) || amount <= 0) {
        input.classList.add('is-invalid');
        input.focus();
        showToast('请填写大于 0 的目标金额');
        return;
      }
      const useDefault = sheet.querySelector('#budget-default').checked;
      store.setBudget(ui.month, amount, useDefault);
      closeSheet();
      render();
      showToast('月目标已保存');
    }
  });
}

// ─────────────────────────────────────────────
// Category manager
// ─────────────────────────────────────────────

function openCategoryManager() {
  const categories = store.getData().categories;
  const sheet = openSheet(`
    <section class="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-header">
        <button class="icon-button" type="button" data-action="back-to-settings" aria-label="返回设置">${icon('chevron-left')}</button>
        <div class="sheet-header-center">
          <span class="sheet-eyebrow">CATEGORIES</span>
          <h2 id="sheet-title">商品类型</h2>
        </div>
        <button class="icon-button" type="button" data-action="new-category" aria-label="新增类型">${icon('plus')}</button>
      </header>
      <div class="sheet-body">
        <p class="sheet-intro">类型越贴近你的生活，统计越有用。删除一个类型时，相关记录会归到「其他」。</p>
        <div class="category-manage-list">
          ${categories.map((category) => {
            const count = store.getData().transactions.filter((txn) => txn.categoryId === category.id).length;
            return `
              <button class="category-manage-row" type="button" data-action="edit-category" data-id="${attr(category.id)}">
                <span class="txn-icon" style="${categoryStyle(category)}">${icon(category.icon)}</span>
                <span class="category-manage-main">
                  <strong>${escapeHTML(category.name)}</strong>
                  <small>${count} 笔记录</small>
                </span>
                ${category.id === 'other' ? '<span class="tag">固定</span>' : ''}
                ${icon('chevron-right')}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    </section>
  `, { type: 'categories' });
  if (!sheet) return;

  sheet.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'back-to-settings') openSettings();
    if (button.dataset.action === 'new-category') openCategoryEditor(null);
    if (button.dataset.action === 'edit-category') openCategoryEditor(button.dataset.id);
  });
}

function openCategoryEditor(categoryId) {
  const category = categoryId ? store.getData().categories.find((item) => item.id === categoryId) : null;
  const editing = Boolean(category);
  const name = category?.name || '';
  const selectedIcon = category?.icon || 'dots';
  const selectedColor = category?.color || CATEGORY_COLORS[0];
  const isFixed = category?.id === 'other';

  const colors = CATEGORY_COLORS.map((color) => `
    <button class="color-swatch ${color === selectedColor ? 'is-active' : ''}" type="button" data-color="${color}" aria-label="选择颜色 ${color}" aria-pressed="${color === selectedColor}" style="background:${color}">
      ${color === selectedColor ? icon('check') : ''}
    </button>
  `).join('');
  const icons = CATEGORY_ICONS.map((iconName) => `
    <button class="icon-choice ${iconName === selectedIcon ? 'is-active' : ''}" type="button" data-icon="${iconName}" aria-label="选择图标 ${iconName}" aria-pressed="${iconName === selectedIcon}">
      ${icon(iconName)}
    </button>
  `).join('');

  const sheet = openSheet(`
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-header">
        <button class="icon-button" type="button" data-action="back-to-categories" aria-label="返回类型列表">${icon('chevron-left')}</button>
        <div class="sheet-header-center">
          <span class="sheet-eyebrow">${editing ? 'EDIT CATEGORY' : 'NEW CATEGORY'}</span>
          <h2 id="sheet-title">${editing ? '编辑类型' : '新增类型'}</h2>
        </div>
        <span class="icon-button-spacer"></span>
      </header>
      <div class="sheet-body">
        <div class="form-section">
          <label class="field-label" for="category-name">类型名称</label>
          <input class="text-input" id="category-name" type="text" maxlength="12" autocomplete="off" placeholder="例如：宠物" value="${escapeHTML(name)}">
        </div>
        <div class="form-section">
          <span class="field-label">颜色</span>
          <div class="color-grid">${colors}</div>
        </div>
        <div class="form-section">
          <span class="field-label">图标</span>
          <div class="icon-grid">${icons}</div>
        </div>
        ${isFixed ? `<p class="smart-note form-note">${icon('info')}「其他」是兜底类型，不能删除，但可以改名字。</p>` : ''}
        ${editing && !isFixed ? `<button class="button button-danger-ghost button-wide" type="button" data-action="delete-category">${icon('trash')}删除这个类型</button>` : ''}
      </div>
      <footer class="sheet-footer location-actions">
        <button class="button button-secondary" type="button" data-close-sheet>取消</button>
        <button class="button button-primary" type="button" data-action="save-category">保存类型</button>
      </footer>
    </section>
  `, { type: 'category-editor' });
  if (!sheet) return;

  let draftColor = selectedColor;
  let draftIcon = selectedIcon;

  sheet.addEventListener('click', (event) => {
    const colorButton = event.target.closest('[data-color]');
    if (colorButton) {
      draftColor = colorButton.dataset.color;
      sheet.querySelectorAll('[data-color]').forEach((button) => {
        const active = button.dataset.color === draftColor;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
        button.innerHTML = active ? icon('check') : '';
      });
      return;
    }
    const iconButton = event.target.closest('[data-icon]');
    if (iconButton) {
      draftIcon = iconButton.dataset.icon;
      sheet.querySelectorAll('[data-icon]').forEach((button) => {
        const active = button.dataset.icon === draftIcon;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      return;
    }
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    if (actionButton.dataset.action === 'back-to-categories') {
      openCategoryManager();
      return;
    }
    if (actionButton.dataset.action === 'save-category') {
      const nameInput = sheet.querySelector('#category-name');
      const value = nameInput.value.trim();
      if (!value) {
        nameInput.classList.add('is-invalid');
        nameInput.focus();
        showToast('请填写类型名称');
        return;
      }
      try {
        if (editing) {
          store.updateCategory(category.id, { name: value, icon: draftIcon, color: draftColor });
        } else {
          store.addCategory({ name: value, icon: draftIcon, color: draftColor });
        }
        openCategoryManager();
        showToast(editing ? '类型已更新' : '类型已添加');
      } catch (error) {
        showToast(error.message || '保存失败');
      }
      return;
    }
    if (actionButton.dataset.action === 'delete-category') {
      const count = store.getData().transactions.filter((txn) => txn.categoryId === category.id).length;
      const message = count > 0
        ? `删除「${category.name}」后，这 ${count} 笔记录会归到「其他」。确定删除吗？`
        : `确定删除「${category.name}」吗？`;
      if (!window.confirm(message)) return;
      const affected = store.deleteCategory(category.id);
      openCategoryManager();
      showToast(affected > 0 ? `类型已删除，${affected} 笔记录已归到「其他」` : '类型已删除');
    }
  });
}

// ─────────────────────────────────────────────
// Settings
// ─────────────────────────────────────────────

function settingsCount() {
  return store.getData().transactions.length;
}

function openSettings() {
  const data = store.getData();
  const standalone = isStandalone();
  const sheet = openSheet(`
    <section class="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-header">
        <div>
          <span class="sheet-eyebrow">SETTINGS</span>
          <h2 id="sheet-title">设置</h2>
        </div>
        <button class="icon-button" type="button" data-close-sheet aria-label="关闭">${icon('close')}</button>
      </header>
      <div class="sheet-body">
        <section class="local-card">
          <div class="local-card-icon">${icon('wallet')}</div>
          <div>
            <span class="eyebrow">LOCAL FIRST</span>
            <h3>这是一本只属于你的本地账本</h3>
            <p>${settingsCount()} 笔记录只保存在这台手机当前打开的简账里，不上传云端，也不需要登录。</p>
          </div>
        </section>

        <nav class="settings-list" aria-label="设置项">
          <button class="settings-row" type="button" data-action="open-category-manager">
            <span class="settings-row-icon">${icon('basket')}</span>
            <span class="settings-row-main"><strong>商品类型管理</strong><small>${data.categories.length} 个类型</small></span>
            ${icon('chevron-right')}
          </button>
          <button class="settings-row" type="button" data-action="open-install-guide">
            <span class="settings-row-icon">${icon('share')}</span>
            <span class="settings-row-main"><strong>安装到主屏幕</strong><small>${standalone ? '已安装，离线也能打开' : '建议先安装，再用简账'}</small></span>
            ${icon('chevron-right')}
          </button>
        </nav>

        <section class="settings-section">
          <div class="settings-section-head">
            <span class="eyebrow">BACKUP</span>
            <h3>备份与迁移</h3>
          </div>
          <p class="settings-note">换手机、清理缓存或从 Safari 切换到主屏幕版本前，先导出备份。</p>
          <div class="backup-actions">
            <button class="backup-button" type="button" data-action="export-json">${icon('download')}<span><strong>导出 JSON</strong><small>完整备份</small></span></button>
            <button class="backup-button" type="button" data-action="export-csv">${icon('download')}<span><strong>导出 CSV</strong><small>表格查看</small></span></button>
            <button class="backup-button" type="button" data-action="import-backup">${icon('upload')}<span><strong>导入备份</strong><small>合并记录</small></span></button>
          </div>
          <input class="visually-hidden" id="import-file" type="file" accept="application/json,.json">
        </section>

        <section class="limitation-card">
          <div class="limitation-icon">${icon('alert')}</div>
          <div>
            <h3>关于“自动记账”</h3>
            <p>iOS 不开放微信、支付宝的账单读取权限，所以第三方 App 无法在后台静默记录每一笔支付。简账用截图/账单文字识别来减少输入，识别后由你确认，再保存到本机。</p>
          </div>
        </section>

        <section class="settings-section">
          <div class="settings-section-head">
            <span class="eyebrow">ABOUT</span>
            <h3>关于简账</h3>
          </div>
          <div class="about-row"><span>版本</span><span>${APP_VERSION}</span></div>
          <div class="about-row"><span>存储</span><span>本机浏览器 / 主屏幕应用</span></div>
          <div class="about-row"><span>网络</span><span>查看和记账可离线；首次截图识别需联网加载模型</span></div>
        </section>

        <button class="button button-danger-ghost button-wide" type="button" data-action="clear-all">${icon('trash')}清空所有数据</button>
        <p class="settings-footnote">只有你主动导出，数据才会离开这台手机。请妥善保管导出的文件。</p>
        ${store.getStorageWarning() ? `<p class="settings-warning">${icon('alert')}${escapeHTML(store.getStorageWarning())}</p>` : ''}
      </div>
    </section>
  `, { type: 'settings' });
  if (!sheet) return;

  sheet.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    const action = actionButton.dataset.action;
    if (action === 'open-category-manager') {
      openCategoryManager();
      return;
    }
    if (action === 'open-install-guide') {
      openInstallGuide();
      return;
    }
    if (action === 'export-json') {
      downloadFile(`jianzhang-backup-${M.todayISO()}.json`, store.exportJSON(), 'application/json');
      showToast('已生成 JSON 备份');
      return;
    }
    if (action === 'export-csv') {
      downloadFile(`jianzhang-transactions-${M.todayISO()}.csv`, store.exportCSV(), 'text/csv');
      showToast('已生成 CSV 文件');
      return;
    }
    if (action === 'import-backup') {
      sheet.querySelector('#import-file').click();
      return;
    }
    if (action === 'clear-all') {
      if (!window.confirm('确定清空所有记录、类型和预算吗？这个操作无法撤销，建议先导出备份。')) return;
      store.resetAll();
      ui.month = M.monthKey(new Date());
      ui.stats = {
        period: 'month',
        anchor: M.todayISO(new Date()),
        customStart: M.monthRange(M.monthKey(new Date())).start,
        customEnd: M.monthRange(M.monthKey(new Date())).end,
      };
      ui.filters = { category: 'all', platform: 'all', query: '' };
      closeSheet();
      render();
      showToast('所有数据已清空');
    }
  });

  sheet.addEventListener('change', (event) => {
    if (event.target.id !== 'import-file') return;
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = store.importBackup(String(reader.result || ''));
        closeSheet();
        render();
        showToast(`已导入 ${result.addedTransactions} 笔记录`);
      } catch (error) {
        showToast(`导入失败：${error.message || '文件格式不对'}`);
      }
    };
    reader.onerror = () => showToast('读取备份文件失败');
    reader.readAsText(file);
  });
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ─────────────────────────────────────────────
// Install guide / onboarding
// ─────────────────────────────────────────────

function installStepsHTML() {
  return `
    <ol class="install-steps">
      <li><span class="step-number">1</span><div><strong>用 iPhone 的 Safari 打开</strong><span>如果不是 Safari，先在右上角选择在 Safari 中打开。</span></div></li>
      <li><span class="step-number">2</span><div><strong>点底部中间的分享按钮</strong><span>就是那个方框向上箭头的图标。</span></div></li>
      <li><span class="step-number">3</span><div><strong>找到“添加到主屏幕”</strong><span>位置可能在分享面板的“更多”里。</span></div></li>
      <li><span class="step-number">4</span><div><strong>点“添加”，从主屏幕打开简账</strong><span>之后就像普通 App 一样，从桌面图标进入。</span></div></li>
    </ol>
  `;
}

function openInstallGuide() {
  const standalone = isStandalone();
  const sheet = openSheet(`
    <section class="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <header class="sheet-header">
        <div>
          <span class="sheet-eyebrow">${standalone ? 'INSTALLED' : 'ADD TO HOME SCREEN'}</span>
          <h2 id="sheet-title">${standalone ? '已经安装好了' : '把它放到主屏幕上'}</h2>
        </div>
        <button class="icon-button" type="button" data-close-sheet aria-label="关闭">${icon('close')}</button>
      </header>
      <div class="sheet-body">
        <section class="install-cover">
          <div class="install-mark" aria-hidden="true">简</div>
          <p>${standalone ? '你正在从主屏幕使用简账，数据和离线能力都准备好了。' : '简账可以像 App 一样从主屏幕打开，离线也能查看记录。'}</p>
        </section>
        ${standalone ? '' : installStepsHTML()}
        <section class="install-note">
          ${icon('info')}
          <p>${standalone ? '如果换了手机，或清除了浏览器数据，记录不会自己跟着走。请先在设置里导出 JSON 备份。' : `Safari 里的简账和主屏幕里的简账不会自动共享数据。建议先安装、再开始记账；如果已经在 Safari 记了几笔，请先导出备份，安装后再导入。${isWeChat() ? ' 你正在微信里打开这个链接，请先点右上角“…”选择在 Safari 中打开。' : ''}`}</p>
        </section>
        <section class="limitation-card compact">
          <div class="limitation-icon">${icon('alert')}</div>
          <div>
            <h3>为什么还要识别，而不是全自动？</h3>
            <p>iPhone 不允许第三方 App 直接读取微信、支付宝的支付账单。简账能做的是把“截图/账单文字 → 填表”这一步自动化，保存前仍由你确认。</p>
          </div>
        </section>
      </div>
      <footer class="sheet-footer">
        <button class="button button-primary button-wide" type="button" data-close-sheet>知道了</button>
      </footer>
    </section>
  `, { type: 'install-guide' });
  if (!sheet) return;
}

function openOnboarding() {
  if (onboardingOpen) return;
  onboardingOpen = true;
  onboardingRoot.classList.add('is-open');
  onboardingRoot.innerHTML = `
    <div class="onboarding-screen" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" tabindex="-1">
      <div class="onboarding-card">
        <div class="onboarding-mark" aria-hidden="true">简</div>
        <span class="eyebrow">WELCOME TO ${APP_NAME}</span>
        <h1 id="onboarding-title">先把简账，<br>放到主屏幕上。</h1>
        <p class="onboarding-lede">这样它更像一个 App，也能离线打开。你的账本只保存在这台手机里。</p>
        ${installStepsHTML()}
        <div class="onboarding-note">
          ${icon('info')}
          <p>${isWeChat() ? '你正在微信里打开这个页面，微信不能直接添加到主屏幕。请先点右上角“…”选择在 Safari 中打开，再按上面步骤安装。' : 'Safari 和主屏幕版本的存储是分开的。建议现在先安装，再开始记账；如果已经在 Safari 里记过账，请先到设置里导出 JSON 备份，安装后再导入。'}</p>
        </div>
        <button class="button button-primary button-wide" type="button" id="onboarding-dismiss">继续在浏览器使用</button>
        <p class="onboarding-footnote">安装后，回到这里从主屏幕打开即可。设置里随时可以再看安装步骤。</p>
      </div>
    </div>
  `;
  document.documentElement.classList.add('sheet-open');
  document.body.classList.add('sheet-open');
  appEl.inert = true;
  appEl.setAttribute('aria-hidden', 'true');
  onboardingRoot.querySelector('#onboarding-dismiss').addEventListener('click', () => {
    store.setInstallTipDismissed(true);
    closeOnboarding();
  });
  requestAnimationFrame(() => {
    onboardingRoot.querySelector('.onboarding-screen')?.focus({ preventScroll: true });
  });
}

// ─────────────────────────────────────────────
// Toasts
// ─────────────────────────────────────────────

function showToast(message, options = {}) {
  const { actionLabel, onAction, duration = 3600 } = options;
  window.clearTimeout(toastTimer);
  toastRoot.innerHTML = `
    <div class="toast">
      <span>${escapeHTML(message)}</span>
      ${actionLabel ? `<button class="toast-action" type="button">${escapeHTML(actionLabel)}</button>` : ''}
    </div>
  `;
  const toast = toastRoot.querySelector('.toast');
  if (actionLabel && onAction) {
    toastRoot.querySelector('.toast-action').addEventListener('click', () => {
      window.clearTimeout(toastTimer);
      toastRoot.innerHTML = '';
      onAction();
    });
  }
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  toastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
    window.setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, 220);
  }, duration);
}

// ─────────────────────────────────────────────
// Render / actions
// ─────────────────────────────────────────────

function render() {
  if (ui.tab === 'stats') renderStats();
  else if (ui.tab === 'budget') renderBudget();
  else renderHome();
  renderBottomNav();
}

function switchTab(tab) {
  if (!['home', 'stats', 'budget'].includes(tab)) return;
  ui.tab = tab;
  store.setLastTab(tab);
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function handleChromeAction(event) {
  const actionButton = event.target.closest('[data-action]');
  if (!actionButton) return;
  if (actionButton.dataset.action === 'go-home') switchTab('home');
  if (actionButton.dataset.action === 'open-settings') openSettings();
  if (actionButton.dataset.action === 'switch-tab') switchTab(actionButton.dataset.tab);
}

function handleViewAction(event) {
  const bar = event.target.closest('[data-bar-index]');
  if (bar) {
    const caption = view.querySelector('#chart-caption');
    if (caption) {
      const amount = Number(bar.dataset.barAmount) || 0;
      caption.classList.add('is-active');
      caption.innerHTML = `<span>${escapeHTML(bar.dataset.barLabel)}</span><strong>${M.formatMoney(amount)}</strong>`;
    }
    return;
  }

  const actionButton = event.target.closest('[data-action]');
  if (!actionButton) return;
  const action = actionButton.dataset.action;
  const handlers = {
    'switch-tab': () => switchTab(actionButton.dataset.tab),
    'home-prev-month': () => {
      ui.month = M.addMonths(ui.month, -1);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'home-next-month': () => {
      ui.month = M.addMonths(ui.month, 1);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'go-current-month': () => {
      ui.month = M.monthKey(new Date());
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'open-add': () => openAddSheet(),
    'add-from-screenshot': () => openAddSheet({ ocr: true }),
    'open-transaction': () => {
      const transaction = store.getTransaction(actionButton.dataset.id);
      if (transaction) openAddSheet({ transaction });
    },
    'open-budget': () => openBudgetSheet(),
    'open-filter': () => openFilterSheet(),
    'clear-filter': () => {
      ui.filters = { category: 'all', platform: 'all', query: '' };
      render();
    },
    'remove-filter': () => {
      const filter = actionButton.dataset.filter;
      if (filter === 'category') ui.filters.category = 'all';
      if (filter === 'platform') ui.filters.platform = 'all';
      if (filter === 'query') ui.filters.query = '';
      render();
    },
    'set-period': () => {
      ui.stats.period = actionButton.dataset.period;
      if (ui.stats.period === 'custom') {
        ui.stats.customStart ||= M.monthRange(M.monthKey(ui.stats.anchor)).start;
        ui.stats.customEnd ||= M.monthRange(M.monthKey(ui.stats.anchor)).end;
      }
      render();
    },
    'stats-prev': () => stepStatsPeriod(-1),
    'stats-next': () => stepStatsPeriod(1),
    'budget-prev-month': () => {
      ui.month = M.addMonths(ui.month, -1);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'budget-next-month': () => {
      ui.month = M.addMonths(ui.month, 1);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'edit-budget': () => openBudgetSheet(),
    'clear-budget': () => {
      if (!window.confirm(`确定清除 ${M.formatMonthCN(ui.month)} 的单独预算设置吗？`)) return;
      store.clearMonthBudget(ui.month);
      render();
      showToast('已清除这个月的单独目标');
    },
  };
  const handler = handlers[action];
  if (handler) handler();
}

function handleViewChange(event) {
  const rangeInput = event.target.closest('[data-range-input]');
  if (!rangeInput) return;
  const value = rangeInput.value;
  if (!M.isValidISODate(value)) return;
  if (rangeInput.dataset.rangeInput === 'start') ui.stats.customStart = value;
  if (rangeInput.dataset.rangeInput === 'end') ui.stats.customEnd = value;
  if (ui.stats.customStart > ui.stats.customEnd) {
    [ui.stats.customStart, ui.stats.customEnd] = [ui.stats.customEnd, ui.stats.customStart];
  }
  render();
}

function stepStatsPeriod(direction) {
  const period = ui.stats.period;
  if (period === 'day') ui.stats.anchor = M.addDays(ui.stats.anchor, direction);
  else if (period === 'week') ui.stats.anchor = M.addDays(ui.stats.anchor, 7 * direction);
  else if (period === 'month') ui.stats.anchor = `${M.addMonths(M.monthKey(ui.stats.anchor), direction)}-01`;
  else if (period === 'year') ui.stats.anchor = `${Number(ui.stats.anchor.slice(0, 4)) + direction}-01-01`;
  render();
}

function handleModalGlobalClick(event) {
  if (event.target.closest('[data-close-sheet]')) {
    closeSheet();
  }
}

function handleKeydown(event) {
  if (event.key !== 'Escape') return;
  if (activeSheet) closeSheet();
  else if (onboardingOpen) {
    store.setInstallTipDismissed(true);
    closeOnboarding();
  }
}

function handleAppKeydown(event) {
  if (event.key !== 'Tab' || (!activeSheet && !onboardingOpen)) return;
  const container = activeSheet ? activeSheet.sheet : onboardingRoot.querySelector('.onboarding-screen');
  if (!container) return;
  const focusable = [...container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((element) => element.offsetParent !== null);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service Worker 注册失败', error);
    });
  });
}

function maybeShowOnboarding() {
  if (!isIOS() || isStandalone()) return;
  if (store.getData().settings.installTipDismissed) return;
  window.setTimeout(() => {
    if (!activeSheet) openOnboarding();
  }, 350);
}

function init() {
  renderTopbar();
  renderFab();
  renderBottomNav();
  render();
  if (!isCoarsePointer()) {
    fab.classList.add('fab-desktop');
  }
  topbar.addEventListener('click', handleChromeAction);
  bottomNav.addEventListener('click', handleChromeAction);
  view.addEventListener('click', handleViewAction);
  view.addEventListener('change', handleViewChange);
  fab.addEventListener('click', () => openAddSheet());
  modalRoot.addEventListener('click', handleModalGlobalClick);
  document.addEventListener('keydown', handleKeydown);
  document.addEventListener('keydown', handleAppKeydown);
  registerServiceWorker();
  maybeShowOnboarding();
  if (store.getStorageWarning()) showToast(store.getStorageWarning(), { duration: 8000 });
  if (!navigator.storage?.persist) return;
  navigator.storage.persist().catch(() => {});
}

init();
