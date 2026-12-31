const test = require('node:test')
const assert = require('node:assert/strict')
const {
  parseChineseNumber,
  parseDiscountFactor,
  parsePercentFactor,
  parseDurationMs,
  formatSpokenDuration,
  formatCalcResult,
  formatSpokenNumber,
} = require('./numbers')

test('parseChineseNumber 支持中文、阿拉伯及口语混合写法', () => {
  assert.equal(parseChineseNumber('零'), 0)
  assert.equal(parseChineseNumber('十'), 10)
  assert.equal(parseChineseNumber('十五'), 15)
  assert.equal(parseChineseNumber('三十七'), 37)
  assert.equal(parseChineseNumber('四十八'), 48)
  assert.equal(parseChineseNumber('三百二'), 320)
  assert.equal(parseChineseNumber('两百五'), 250)
  assert.equal(parseChineseNumber('三百二十八'), 328)
  assert.equal(parseChineseNumber('一千二'), 1200)
  assert.equal(parseChineseNumber('三点五'), 3.5)
  assert.equal(parseChineseNumber('负五'), -5)
  assert.equal(parseChineseNumber('1.5万'), 15000)
  assert.equal(parseChineseNumber('半'), 0.5)
  assert.equal(parseChineseNumber('一刻钟'), 15)
  assert.equal(parseChineseNumber('不是数字'), null)
})

test('parseDiscountFactor 与 parsePercentFactor 正确解析折扣和百分比', () => {
  assert.equal(parseDiscountFactor('打八五折'), 0.85)
  assert.equal(parseDiscountFactor('85折'), 0.85)
  assert.equal(parseDiscountFactor('8.5折'), 0.85)
  assert.equal(parseDiscountFactor('八折'), 0.8)
  assert.equal(parseDiscountFactor('对折'), 0.5)
  assert.equal(parseDiscountFactor('半价'), 0.5)
  assert.equal(parsePercentFactor('百分之二十'), 0.2)
  assert.equal(parsePercentFactor('20%'), 0.2)
})

test('parseDurationMs 区分相对时长、绝对时刻、过短、过长/跨天与重复周期', () => {
  const now = new Date(2026, 11, 30, 17, 5, 0) // 2026-12-30 17:05

  assert.deepEqual(parseDurationMs('10秒后叫我', now), { kind: 'duration', durationMs: 10000 })
  assert.deepEqual(parseDurationMs('半分钟后提醒我', now), { kind: 'duration', durationMs: 30000 })
  assert.deepEqual(parseDurationMs('两分半后叫我', now), { kind: 'duration', durationMs: 150000 })
  assert.deepEqual(parseDurationMs('十分钟后叫我关火', now), { kind: 'duration', durationMs: 600000 })
  assert.deepEqual(parseDurationMs('10分钟后提醒我', now), { kind: 'duration', durationMs: 600000 })
  assert.deepEqual(parseDurationMs('一刻钟后叫我', now), { kind: 'duration', durationMs: 900000 })
  assert.deepEqual(parseDurationMs('半小时后叫我', now), { kind: 'duration', durationMs: 1800000 })
  assert.deepEqual(parseDurationMs('一个半小时后叫我', now), { kind: 'duration', durationMs: 5400000 })
  assert.deepEqual(parseDurationMs('1小时20分后提醒我', now), { kind: 'duration', durationMs: 4800000 })
  assert.deepEqual(parseDurationMs('1.5小时后叫我', now), { kind: 'duration', durationMs: 5400000 })

  // 当天 17:05 → 下午六点（55 分钟）
  const abs = parseDurationMs('下午六点提醒我开会', now)
  assert.equal(abs.kind, 'duration')
  assert.equal(abs.absolute, true)
  assert.equal(abs.durationMs, 55 * 60 * 1000)

  // 当天 17:05 → 晚上八点半（超过 2 小时）
  assert.deepEqual(parseDurationMs('晚上8点半叫我', now), { kind: 'too_long' })
  assert.deepEqual(parseDurationMs('明天早上八点叫我', now), { kind: 'too_long' })
  assert.deepEqual(parseDurationMs('3小时后提醒我', now), { kind: 'too_long' })
  assert.deepEqual(parseDurationMs('5秒后叫我', now), { kind: 'too_short' })
  assert.deepEqual(parseDurationMs('每天早上八点提醒我', now), { kind: 'recurring' })
  assert.deepEqual(parseDurationMs('你好呀', now), { kind: 'none' })
})

test('formatSpokenDuration 与 formatCalcResult 符合口语与两位小数规范', () => {
  assert.equal(formatSpokenDuration(600000), '十分钟')
  assert.equal(formatSpokenDuration(90000), '一分钟三十秒')
  assert.equal(formatSpokenDuration(4800000), '一个小时二十分')
  assert.equal(formatSpokenDuration(5400000), '一个半小时')
  assert.equal(formatCalcResult(278.8), '278.8')
  assert.equal(formatCalcResult(278.80000000000007), '278.8')
  assert.equal(formatCalcResult(10 / 3), '3.33')
  assert.equal(formatCalcResult(1776), '1776')
  assert.equal(formatSpokenNumber(-5.2), '负5.2')
})
