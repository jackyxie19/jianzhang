import { DEFAULT_CATEGORIES } from './config.js';
import { isValidISODate, monthKey, pad2, toISODate } from './model.js';

export function normalizeText(raw) {
  return String(raw || '')
    .replace(/\r/g, '\n')
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 65248))
    .replace(/[．]/g, '.')
    .replace(/[：]/g, ':')
    .replace(/[，]/g, ',')
    .replace(/[￥]/g, '¥')
    .replace(/\u00a0/g, ' ')
    // OCR often inserts a space between every Chinese character. Remove those
    // intra-line spaces so labels like 「收款商户」 still match.
    .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function compact(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, '');
}

export function extractAmountCents(raw) {
  const text = normalizeText(raw);
  const lines = text.split('\n');
  const candidates = [];
  const seen = new Set();

  const addCandidate = (match, line, lineIndex, baseScore, index) => {
    const amountText = String(match[1] ?? match[2] ?? '').replace(/,/g, '');
    const value = Number(amountText);
    if (!Number.isFinite(value) || value <= 0) return;
    const key = `${lineIndex}:${index}:${value}`;
    if (seen.has(key)) return;
    seen.add(key);

    const lowerLine = line.toLowerCase();
    let score = baseScore;
    if (/支付成功|付款成功|交易成功|已支付|实付|支付金额|付款金额|本次支付|消费金额/.test(line)) score += 3;
    if (/实付|实际支付|实际付款/.test(line)) score += 2;
    if (/余额|可用|额度|优惠|立减|满减|返现|红包|积分|手续费|退款|收款|收入|原价|当前|剩余/.test(lowerLine)) score -= 7;
    if (/^\s*[¥￥]?\s*[\d,]+(?:\.\d{1,2})?\s*$/.test(line)) score += 1;
    if (line.length <= 20) score += 1;
    if (lineIndex <= 7) score += 1;
    if (lineIndex === 0) score += 1;
    if (/\.\d{2}$/.test(amountText)) score += 1;

    candidates.push({
      value,
      score,
      lineIndex,
      index,
      raw: match[0],
      line,
    });
  };

  const patterns = [
    { regex: /(?:¥|RMB|CNY)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi, base: 4 },
    {
      regex: /(?:支付金额|付款金额|交易金额|消费金额|实付金额|实付|本次支付|合计)\s*[:：]?\s*(?:¥|RMB|CNY)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi,
      base: 7,
    },
    { regex: /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*元/g, base: 3 },
  ];

  for (const { regex, base } of patterns) {
    lines.forEach((line, lineIndex) => {
      let match;
      let index = 0;
      regex.lastIndex = 0;
      while ((match = regex.exec(line)) !== null) {
        addCandidate(match, line, lineIndex, base, index);
        index += 1;
      }
    });
  }

  if (candidates.length === 0) {
    const fallback = /(?<![\d.])([0-9][0-9,]*(?:\.[0-9]{1,2}))(?![\d.])/g;
    lines.forEach((line, lineIndex) => {
      let match;
      let index = 0;
      fallback.lastIndex = 0;
      while ((match = fallback.exec(line)) !== null) {
        addCandidate(match, line, lineIndex, 1, index);
        index += 1;
      }
    });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score || a.lineIndex - b.lineIndex || a.index - b.index);
  return {
    amountCents: Math.round(candidates[0].value * 100),
    amountText: candidates[0].value.toFixed(2),
    confidence: Math.max(0, Math.min(1, candidates[0].score / 12)),
  };
}

function validDateTime(year, month, day, hour, minute) {
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  if (hour !== null && (hour < 0 || hour > 23 || minute < 0 || minute > 59)) return null;
  return { date: toISODate(date), time: hour !== null ? `${pad2(hour)}:${pad2(minute)}` : null };
}

export function extractDateTime(raw, now = new Date()) {
  const text = normalizeText(raw);
  const thisYear = now.getFullYear();

  const full = /(20\d{2})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})\s*日?(?:\s*(\d{1,2})\s*:\s*(\d{2}))?/.exec(text);
  if (full) {
    const result = validDateTime(
      Number(full[1]),
      Number(full[2]),
      Number(full[3]),
      full[4] !== undefined ? Number(full[4]) : null,
      full[5] !== undefined ? Number(full[5]) : null,
    );
    if (result) return { ...result, found: true };
  }

  const monthDay = /(\d{1,2})\s*月\s*(\d{1,2})\s*日?(?:\s*(\d{1,2})\s*:\s*(\d{2}))?/.exec(text);
  if (monthDay) {
    const result = validDateTime(
      thisYear,
      Number(monthDay[1]),
      Number(monthDay[2]),
      monthDay[3] !== undefined ? Number(monthDay[3]) : null,
      monthDay[4] !== undefined ? Number(monthDay[4]) : null,
    );
    if (result) return { ...result, found: true };
  }

  const slash = /(?:^|\n)\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s+(\d{1,2})\s*:\s*(\d{2}))?/.exec(text);
  if (slash) {
    const result = validDateTime(
      thisYear,
      Number(slash[1]),
      Number(slash[2]),
      slash[3] !== undefined ? Number(slash[3]) : null,
      slash[4] !== undefined ? Number(slash[4]) : null,
    );
    if (result) return { ...result, found: true };
  }

  const relative = /(今天|今日|昨天|昨日)(?:\s*(\d{1,2})\s*:\s*(\d{2}))?/.exec(text);
  if (relative) {
    const date = new Date(now);
    if (relative[1].includes('昨')) date.setDate(date.getDate() - 1);
    const time = relative[2] !== undefined
      ? `${pad2(Number(relative[2]))}:${pad2(Number(relative[3]))}`
      : null;
    return { date: toISODate(date), time, found: true };
  }

  const timeOnly = /(?:^|\n|\s)([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?::\d{2})?/.exec(text);
  if (timeOnly) {
    return {
      date: toISODate(now),
      time: `${pad2(Number(timeOnly[1]))}:${pad2(Number(timeOnly[2]))}`,
      found: true,
    };
  }

  return { date: toISODate(now), time: null, found: false };
}

export function detectPlatform(raw) {
  const text = normalizeText(raw);
  if (/Apple\s*Pay|苹果支付/i.test(text)) return 'applepay';
  if (/微信支付|微信|财付通|零钱通|零钱/.test(text)) return 'wechat';
  if (/支付宝|蚂蚁|花呗|余额宝|芝麻信用/.test(text)) return 'alipay';
  if (/银行卡|储蓄卡|信用卡|银行|招商|工商银行|建设银行|农业银行|中国银行|交通银行|邮储|尾号\d{4}/.test(text)) return 'bank';
  if (/现金|纸币/.test(text)) return 'cash';
  return null;
}

function cleanMerchantName(value) {
  return value
    .replace(/^[:：\s]+/, '')
    .replace(/\s+([()（）,，。；;:：])/g, '$1')
    .replace(/([()（）])\s+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/[，,。；;]+$/, '')
    .trim()
    .slice(0, 40);
}

const MERCHANT_LABELS = [
  '收款商户', '收款方全称', '收款方', '收款人', '商户全称', '商户名称', '交易对方',
  '付款给', '对方账户', '商品名称', '商品说明', '商家名称', '商家', '商品',
];

const IGNORE_MERCHANT = /^(支付成功|付款成功|交易成功|已完成|完成|返回|查看账单|账单详情|交易详情|支付详情|微信支付|支付宝|Apple Pay|苹果支付|零钱|零钱通|余额|余额宝|花呗|银行卡|信用卡|储蓄卡|支付方式|交易时间|支付时间|创建时间|订单号|交易单号|商户单号|当前状态|收\/支|商品|金额|全部|确定|取消|收款商户|收款方全称|收款方|收款人|商户全称|商户名称|交易对方|付款给|对方账户|商品名称|商品说明|商家名称|商家)$/i;

export function extractMerchant(raw) {
  const text = normalizeText(raw);
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);

  for (const line of lines) {
    for (const label of MERCHANT_LABELS) {
      if (label === '商户' && /商户单号|商户编号/.test(line)) continue;
      const match = new RegExp(`${label}\\s*[:：]?\\s*(.+)`).exec(line);
      if (match) {
        const value = cleanMerchantName(match[1]);
        if (value && !IGNORE_MERCHANT.test(value) && !/^\d+$/.test(value)) return value;
      }
    }
  }

  const candidates = [];
  lines.forEach((line, index) => {
    const clean = cleanMerchantName(line);
    if (clean.length < 2 || clean.length > 32) return;
    if (IGNORE_MERCHANT.test(clean)) return;
    if (/^\d[\d\s.-]*$/.test(clean)) return;
    if (/[¥￥]|\d{3,}|\d{1,2}:\d{2}|20\d{2}[年/-]/.test(clean)) return;
    if (/支付|付款|交易|成功|账单|详情|单号|方式|余额|零钱|订单|时间|查看|返回|完成/.test(clean)) return;
    let score = 0;
    if (index <= 6) score += 2;
    if (clean.length <= 14) score += 1;
    if (/店|餐厅|饭店|咖啡|超市|便利店|公司|科技|平台|商城|百货|中心/.test(clean)) score += 2;
    if (/星巴克|麦当劳|肯德基|美团|滴滴|淘宝|京东|盒马|瑞幸|喜茶/.test(clean)) score += 2;
    if (score > 0) candidates.push({ value: clean, score, index });
  });

  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return candidates[0]?.value || '';
}

export function suggestCategory(rawOrMerchant, fullText = '', categories = DEFAULT_CATEGORIES) {
  const merchantText = compact(rawOrMerchant);
  const wholeText = compact(fullText || rawOrMerchant);
  let best = null;
  let bestScore = 0;

  for (const category of categories) {
    const keywords = [...(category.keywords || []), category.name];
    let score = 0;
    for (const keyword of keywords) {
      const needle = compact(keyword);
      if (!needle) continue;
      if (merchantText.includes(needle)) score += needle.length * 2 + 2;
      else if (wholeText.includes(needle)) score += needle.length;
    }
    if (score > bestScore) {
      best = category;
      bestScore = score;
    }
  }

  return best?.id || 'other';
}

export function parsePaymentText(raw, options = {}) {
  const now = options.now || new Date();
  const categories = options.categories || DEFAULT_CATEGORIES;
  const text = normalizeText(raw);
  const amount = extractAmountCents(text);
  const dateTime = extractDateTime(text, now);
  const platform = detectPlatform(text);
  const merchant = extractMerchant(text);
  const categoryId = suggestCategory(merchant, text, categories);

  return {
    amountCents: amount?.amountCents ?? null,
    amountText: amount?.amountText ?? '',
    date: dateTime.date,
    time: dateTime.time || `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    dateFound: dateTime.found,
    platform,
    merchant,
    categoryId,
    rawText: text,
    confidence: {
      amount: amount?.confidence ?? 0,
      date: dateTime.found ? 1 : 0,
      platform: platform ? 1 : 0,
      merchant: merchant ? 1 : 0,
    },
  };
}

export function isLikelyPaymentText(raw) {
  const text = normalizeText(raw);
  return /支付|付款|交易|消费|收款|金额|¥|RMB|CNY|元/.test(text);
}

export function parseScreenshotText(raw, options = {}) {
  const parsed = parsePaymentText(raw, options);
  return {
    ...parsed,
    date: parsed.date || monthKey(options.now || new Date()) + '-01',
    isPayment: isLikelyPaymentText(raw),
  };
}
