import { formatCompactMoney, formatMoney, formatMoneyOnly } from './model.js';

function escapeAttr(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function donutChart(groups, totalCents) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = groups.map((group) => {
    const length = Math.max(0, group.share * circumference);
    const segment = `<circle
      class="donut-segment"
      cx="70" cy="70" r="${radius}"
      stroke="${escapeAttr(group.color)}"
      stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}"
    ></circle>`;
    offset += length;
    return segment;
  }).join('');

  return `
    <div class="donut-wrap" aria-hidden="true">
      <svg class="donut" viewBox="0 0 140 140" role="img" aria-label="支出分类占比">
        <circle class="donut-track" cx="70" cy="70" r="${radius}"></circle>
        <g transform="rotate(-90 70 70)">${segments}</g>
      </svg>
      <div class="donut-center">
        <span class="donut-caption">支出</span>
        <strong>${formatCompactMoney(totalCents)}</strong>
      </div>
    </div>
  `;
}

export function trendChart(buckets) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.amountCents));
  const bars = buckets.map((bucket, index) => {
    const height = bucket.amountCents > 0
      ? Math.max(5, Math.round((bucket.amountCents / max) * 100))
      : 0;
    return `
      <button class="bar-col" type="button" data-bar-index="${index}" data-bar-amount="${bucket.amountCents}" data-bar-label="${escapeAttr(bucket.label)}" aria-label="${escapeAttr(bucket.label)}，${formatMoney(bucket.amountCents)}">
        <span class="bar-track">
          <span class="bar-fill" style="height:${height}%"></span>
        </span>
        <span class="bar-label ${bucket.showLabel ? '' : 'is-hidden'}">${escapeAttr(bucket.label)}</span>
      </button>
    `;
  }).join('');

  return `<div class="trend-chart" style="--bar-count:${buckets.length}">${bars}</div>`;
}

export function categoryLegend(groups, totalCents) {
  if (groups.length === 0) return '';
  return groups.map((group) => {
    const percent = group.share > 0 ? `${Math.round(group.share * 100)}%` : '0%';
    return `
      <div class="legend-row">
        <span class="legend-dot" style="background:${escapeAttr(group.color)}"></span>
        <div class="legend-main">
          <span class="legend-name">${escapeAttr(group.name)}</span>
          <span class="legend-meta">${group.count} 笔 · ${percent}</span>
        </div>
        <span class="legend-amount">${formatMoney(group.amountCents)}</span>
      </div>
    `;
  }).join('');
}

export function platformBar(groups) {
  if (groups.length === 0) return '';
  const segments = groups.map((group) => `
    <span class="platform-segment" style="flex:${Math.max(0.5, group.share * 1000)};background:${escapeAttr(group.color)}" title="${escapeAttr(group.name)}"></span>
  `).join('');
  return `<div class="platform-stack" aria-hidden="true">${segments}</div>`;
}

export function platformLegend(groups) {
  if (groups.length === 0) return '';
  return groups.map((group) => `
    <div class="platform-row">
      <span class="platform-dot" style="background:${escapeAttr(group.color)}"></span>
      <span class="platform-name">${escapeAttr(group.name)}</span>
      <span class="platform-count">${group.count} 笔</span>
      <span class="platform-amount">${formatMoneyOnly(group.amountCents)}</span>
    </div>
  `).join('');
}
