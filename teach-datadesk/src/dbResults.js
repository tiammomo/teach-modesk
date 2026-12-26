import { compareCells, decimalParts } from './dbLayout.js'

// Result rows are positional. A JOIN can return several columns with the same name.
export function columnLabels(columns) {
  return columns.map((name, i) => {
    if (!name) return `第 ${i+1} 列`
    return columns.indexOf(name) === columns.lastIndexOf(name) ? name : `${name}（第 ${i+1} 列）`
  })
}

export function valueLabel(value) {
  if (value === null) return 'NULL'
  if (value === '') return '空字符串'
  // Quote ambiguous strings, while keeping common values like 杭州 easy to read.
  if (typeof value === 'string' && (/^(NULL|空字符串|true|false)$|^\s|\s$|["\n\r\t]/.test(value) || Number.isFinite(Number(value)))) {
    return JSON.stringify(value)
  }
  return String(value)
}

export function searchRows(rows, keyword) {
  const term = keyword.toLowerCase()
  return term ? rows.filter(row => row.some(value =>
    String(value ?? 'NULL').toLowerCase().includes(term))) : rows
}

// Map<column index, Set<raw value>> preserves NULL, empty strings and number types.
export function matchRows(rows, filters) {
  if (!filters.size) return rows
  return rows.filter(row => {
    for (const [column, values] of filters) {
      if (!values.has(row[column])) return false
    }
    return true
  })
}

export function columnChoices(rows, filters, column) {
  // Counts include the keyword and other columns, so additional values remain selectable.
  const others = new Map(filters)
  others.delete(column)
  const counts = new Map()
  for (const row of matchRows(rows, others)) {
    const value = row[column]
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  for (const value of filters.get(column) ?? []) {
    if (!counts.has(value)) counts.set(value, 0)
  }
  return Array.from(counts, ([value, count]) => ({ value, count, label: valueLabel(value) }))
    .sort((a,b) => b.count - a.count)
}

// A result is read-only. Reuse exact decimal parts during one operation,
// without retaining a result or its values after the tab is closed.
function comparator() {
  const cache = new Map()
  function parts(value) {
    if (!cache.has(value)) cache.set(value, decimalParts(value))
    return cache.get(value)
  }
  return (a, b) => compareCells(a, b, parts)
}

export function sortRows(rows, column, ascending) {
  if (column < 0) return rows
  const compare = comparator()
  return [...rows].sort((a,b) => {
    const x = a[column], y = b[column]
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    const cmp = compare(x,y)
    return ascending ? cmp : -cmp
  })
}

// Frequency and extrema are computed from the entire filtered grid, not just
// the visible page. Keep driver strings (especially BIGINT/DECIMAL) as text.
export function columnSummary(rows, column) {
  const choices=columnChoices(rows,new Map(),column)
  const nulls=choices.find(item => item.value===null)?.count ?? 0
  const empty=choices.find(item => item.value==='')?.count ?? 0
  const values=choices.map(item => item.value).filter(value => value!==null)
  const numeric=values.length>0 && values.every(Number.isFinite)
  // DECIMAL and BIGINT commonly arrive as strings. Give the range a separate
  // label because a text column can also contain account numbers or codes.
  const decimalText=values.length>0 && values.every(value =>
    typeof value==='string' && value.length<=256 && /^-?\d+(?:\.\d+)?$/.test(value))
  let min = null, max = null
  if (numeric) {
    min = Math.min(...values)
    max = Math.max(...values)
  } else if (decimalText) {
    // Match stable sort for ties (first minimum, last maximum).
    const compare = comparator()
    min = max = values[0]
    for (const value of values) {
      if (compare(value, min) < 0) min = value
      if (compare(value, max) >= 0) max = value
    }
  }
  return {
    total:rows.length, nulls, empty, distinct:values.length, choices,
    decimalText, min, max,
  }
}
