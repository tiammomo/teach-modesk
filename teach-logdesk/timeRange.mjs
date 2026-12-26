import { timestamp } from './model.mjs'

// UI fields include the last millisecond. Internally ranges are half-open,
// like histogram bins, so two neighboring selections cannot count a row twice.
export function logBounds(rows) {
  let start = Infinity,
    end = -Infinity,
    undated = 0
  for (const { time } of rows) {
    if (time === null) {
      undated++
      continue
    }
    start = Math.min(start, time)
    end = Math.max(end, time + 1)
  }
  return end > start ? { start, end, undated } : null
}

export function trailingRange(bounds, minutes) {
  return { start: Math.max(bounds.start, bounds.end - minutes * 60000), end: bounds.end }
}

export function parseRange(from, to) {
  const parse = (text) => {
    // datetime-local omits seconds when they are zero.
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?$/.test(text)) return null
    return timestamp(text.length === 16 ? text + ':00' : text)
  }
  const start = parse(from),
    last = parse(to)
  if (start === null || last === null) return { error: '请填写完整的起止时间。' }
  if (last < start) return { error: '结束时间不能早于开始时间。' }
  return { range: { start, end: last + 1 } }
}

export function span(a, b) {
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) }
}

export function overlaps(scope, bin) {
  return !!scope && scope.start < bin.end && scope.end > bin.start
}

export function rangeTotals(rows, range) {
  const result = { total: 0, errors: 0, warnings: 0 }
  if (!range) return result
  for (const row of rows) {
    if (row.time === null || row.time < range.start || row.time >= range.end) continue
    result.total++
    if (row.level === 'ERROR') result.errors++
    if (row.level === 'WARN') result.warnings++
  }
  return result
}
