import test from 'node:test';
import assert from 'node:assert/strict';

import {
  detectPlatform,
  extractAmountCents,
  extractDateTime,
  extractMerchant,
  isLikelyPaymentText,
  parsePaymentText,
  parseScreenshotText,
  suggestCategory,
} from '../js/parse.js';
import { DEFAULT_CATEGORIES } from '../js/config.js';

const NOW = new Date(2026, 11, 30, 16, 32);

const WECHAT_TEXT = `微信支付
支付成功
¥25.80
收款商户：瑞幸咖啡(国贸店)
支付时间：2026年12月30日 09:15`;

const ALIPAY_TEXT = `支付宝
付款成功
付款金额 ¥36.50
交易对方 美团外卖
创建时间 2026-12-30 12:05:22`;

test('parses a WeChat payment detail screenshot', () => {
  const result = parsePaymentText(WECHAT_TEXT, { now: NOW });
  assert.equal(result.amountCents, 2580);
  assert.equal(result.amountText, '25.80');
  assert.equal(result.date, '2026-12-30');
  assert.equal(result.time, '09:15');
  assert.equal(result.dateFound, true);
  assert.equal(result.platform, 'wechat');
  assert.equal(result.merchant, '瑞幸咖啡(国贸店)');
  assert.equal(result.categoryId, 'food');
  assert.ok(result.confidence.amount > 0.5);
});

test('parses an Alipay payment detail screenshot', () => {
  const result = parsePaymentText(ALIPAY_TEXT, { now: NOW });
  assert.equal(result.amountCents, 3650);
  assert.equal(result.platform, 'alipay');
  assert.equal(result.merchant, '美团外卖');
  assert.equal(result.categoryId, 'food');
  assert.equal(result.date, '2026-12-30');
  assert.equal(result.time, '12:05');
});

test('parses bank card and Apple Pay records', () => {
  const bank = parsePaymentText(`招商银行信用卡
交易金额 128.00元
商户名称：盒马鲜生
交易时间 12月30日 18:40`, { now: NOW });
  assert.equal(bank.amountCents, 12800);
  assert.equal(bank.platform, 'bank');
  assert.equal(bank.merchant, '盒马鲜生');
  assert.equal(bank.categoryId, 'daily');
  assert.equal(bank.date, '2026-12-30');
  assert.equal(bank.time, '18:40');

  const apple = parsePaymentText(`Apple Pay
交易成功
¥45.00
星巴克
2026-12-30 08:00`, { now: NOW });
  assert.equal(apple.amountCents, 4500);
  assert.equal(apple.platform, 'applepay');
  assert.equal(apple.merchant, '星巴克');
  assert.equal(apple.categoryId, 'food');
  assert.equal(apple.time, '08:00');
});

test('parses OCR text with spaces between Chinese characters', () => {
  const result = parsePaymentText(`微 信 支 付

支付 成 功

¥25.80

收 款 商户 : 瑞 幸 咖啡 (国贸 店 )
支付 时 间 : 2026 年 12 月 30 日 09:15
支付 方 式 : 零钱`, { now: NOW });
  assert.equal(result.amountCents, 2580);
  assert.equal(result.merchant, '瑞幸咖啡(国贸店)');
  assert.equal(result.platform, 'wechat');
  assert.equal(result.categoryId, 'food');
  assert.equal(result.date, '2026-12-30');
  assert.equal(result.time, '09:15');
});

test('accepts a dotted date, full-width digits and full merchant label', () => {
  const result = parsePaymentText(`微信支付
支付金额 ￥８８．００
收款方全称：星巴克企业管理（中国）有限公司
2026.12.30 08:00`, { now: NOW });
  assert.equal(result.amountCents, 8800);
  assert.equal(result.date, '2026-12-30');
  assert.equal(result.time, '08:00');
  assert.equal(result.merchant, '星巴克企业管理（中国）有限公司');
  assert.equal(result.platform, 'wechat');
});

test('date fallbacks cover recent dates, time-only and no date', () => {
  const relative = extractDateTime('微信支付\n交易时间 12月30日 21:05', NOW);
  assert.deepEqual(relative, { date: '2026-12-30', time: '21:05', found: true });

  const timeOnly = extractDateTime('支付宝\n交易时间 07:30', NOW);
  assert.deepEqual(timeOnly, { date: '2026-12-30', time: '07:30', found: true });

  const missing = parsePaymentText('微信支付\n¥15.00', { now: NOW });
  assert.equal(missing.date, '2026-12-30');
  assert.equal(missing.time, '16:32');
  assert.equal(missing.dateFound, false);
});

test('amount extraction prefers the paid total over balance and discount lines', () => {
  const amount = extractAmountCents(`支付金额 ¥88.00
优惠 ¥8.00
余额 ¥1,234.56
实付 ¥80.00`);
  assert.equal(amount.amountCents, 8000);
  assert.equal(amount.amountText, '80.00');

  const plain = extractAmountCents('支付成功\n36.50\n订单号 2026123012345');
  assert.equal(plain.amountCents, 3650);
  assert.equal(extractAmountCents('微信支付 付款成功'), null);
});

test('merchant extraction ignores field labels and app chrome', () => {
  const merchant = extractMerchant(`微信支付
支付成功
商户全称
瑞幸咖啡
支付方式 零钱
当前状态 已完成`);
  assert.equal(merchant, '瑞幸咖啡');
  assert.equal(extractMerchant('¥12.00\n收款方全称：美团'), '美团');
});

test('category suggestions use merchant first, then the full text', () => {
  assert.equal(suggestCategory('星巴克', '', DEFAULT_CATEGORIES), 'food');
  assert.equal(suggestCategory('滴滴出行', '', DEFAULT_CATEGORIES), 'transit');
  assert.equal(suggestCategory('医院挂号', '', DEFAULT_CATEGORIES), 'health');
  assert.equal(suggestCategory('', '支付金额 12 元 收单机构 未知', DEFAULT_CATEGORIES), 'other');
  assert.equal(suggestCategory('美团买菜', '', DEFAULT_CATEGORIES), 'daily');
});

test('payment detection and screenshot wrapper', () => {
  assert.equal(isLikelyPaymentText('微信支付 付款成功 ¥12.00'), true);
  assert.equal(isLikelyPaymentText('今天的天气很好'), false);

  const result = parseScreenshotText('支付宝\n付款成功\n-36.50\n美团外卖\n2026-12-30\n12:05', { now: NOW });
  assert.equal(result.amountCents, 3650);
  assert.equal(result.platform, 'alipay');
  assert.equal(result.merchant, '美团外卖');
  assert.equal(result.isPayment, true);
});

test('platform detection handles common labels', () => {
  assert.equal(detectPlatform('微信支付 零钱'), 'wechat');
  assert.equal(detectPlatform('支付宝 花呗'), 'alipay');
  assert.equal(detectPlatform('招商银行信用卡'), 'bank');
  assert.equal(detectPlatform('Apple Pay 星巴克'), 'applepay');
  assert.equal(detectPlatform('现金 20元'), 'cash');
  assert.equal(detectPlatform('未知平台'), null);
});
