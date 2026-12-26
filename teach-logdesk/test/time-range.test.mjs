import assert from 'node:assert/strict'
import test from 'node:test'
import { readLogs, filterRows, timestamp } from '../model.mjs'
import { logBounds, trailingRange, parseRange, overlaps, span, rangeTotals } from '../timeRange.mjs'

test('快捷时段从日志末尾回溯，未标时间记录独立统计，文件顺序无关', () => {
  const rows = readLogs(
    [
      'INFO no time',
      '2026-12-08 16:00:00.001 ERROR b',
      '2026-12-08 15:59:00.001 INFO a',
      '2026-12-08 15:59:00.002 WARN c',
    ].join('\n'),
  ).rows
  const bounds = logBounds(rows)
  assert.equal(bounds.undated, 1)
  assert.equal(logBounds(rows.slice(0, 1)), null)
  const recent = trailingRange(bounds, 1)
  assert.deepEqual(rangeTotals(rows, recent), { total: 2, errors: 1, warnings: 1 })
  assert.equal(rangeTotals(rows, recent).total, filterRows(rows, { range: recent }).length)
  assert.deepEqual(trailingRange(bounds, 5), { start: bounds.start, end: bounds.end })
})

test('自定义区间使用东八区，精确到毫秒，支持跨天和同一时刻的多条日志', () => {
  const { range } = parseRange('2026-12-08T23:59', '2026-12-09T00:00:00.009')
  assert.deepEqual(range, {
    start: timestamp('2026-12-08T15:59:00Z'),
    end: timestamp('2026-12-08T16:00:00.010Z'),
  })
  const point = parseRange('2026-12-08T23:59', '2026-12-08T23:59').range
  assert.equal(point.end - point.start, 1)
  assert.match(parseRange('2026-02-29T00:00', '2026-03-01T12:00').error, /完整/)
  assert.match(parseRange('2026-01-02T00:00', '2026-01-01T00:00').error, /早于/)
  assert.match(parseRange('', '').error, /完整/)
})

test('从右向左选取包含两端的柱子，紧邻区间互不重叠', () => {
  const a = { start: 5, end: 10 },
    b = { start: 20, end: 25 }
  assert.deepEqual(span(a, b), span(b, a))
  assert.deepEqual(span(b, a), { start: 5, end: 25 })
  assert.equal(overlaps(a, { start: 10, end: 11 }), false)
  assert.equal(overlaps(null, a), false)
  assert.equal(overlaps({ start: 9, end: 21 }, a), true)
})
