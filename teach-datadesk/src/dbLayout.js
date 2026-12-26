export function newLayout() {
  return {
    hidden: [], widths: {}, page: 1, pageSize: 25, scrollLeft: 0, scrollTop: 0,
    filter: '', filters: new Map(),
    sortBy: -1, ascending: true,
  }
}

// Keep the user's column choices only if both the query and its result shape
// are unchanged. Duplicate labels are identified by their original positions.
export function layoutForRun(previous, next, layout, sameQuery) {
  const fresh = { ...newLayout(), pageSize: layout.pageSize }
  if (sameQuery && previous && previous.length === next.length &&
      previous.every((name, index) => name === next[index])) {
    fresh.widths = layout.widths
    fresh.hidden = layout.hidden
  }
  return fresh
}

export function visibleIndices(columns, hidden) {
  return columns.map((_, i) => i).filter(i => !hidden.includes(i))
}

export function toggleColumn(layout, index, count) {
  const pos = layout.hidden.indexOf(index)
  if (pos >= 0) layout.hidden.splice(pos, 1)
  else if (layout.hidden.length < count - 1) {
    layout.hidden.push(index)
    if (layout.sortBy === index) layout.sortBy = -1
  }
}

const collator = new Intl.Collator('zh-CN', { numeric: true })
const decimal = /^(-?)(\d+)(?:\.(\d+))?$/

// Database drivers often send DECIMAL and BIGINT values as strings. Compare
// their digit groups without rounding long identifiers through Number().
export function compareCells(a, b) {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  const x = decimal.exec(String(a))
  const y = decimal.exec(String(b))
  if (!x || !y) return collator.compare(String(a), String(b))
  if (x[1] !== y[1]) return x[1] ? -1 : 1
  const sign = x[1] ? -1 : 1
  const m = x[2].replace(/^0+/, ''), n = y[2].replace(/^0+/, '')
  if (m.length !== n.length) return sign * (m.length - n.length)
  if (m !== n) return sign * (m < n ? -1 : 1)
  const left = x[3] || '', right = y[3] || ''
  const length = Math.max(left.length, right.length)
  const p = left.padEnd(length, '0'), q = right.padEnd(length, '0')
  return p === q ? 0 : sign * (p < q ? -1 : 1)
}

export function exportData(columns, rows, visible, format) {
  const labels = visible.map(i => columns[i])
  const values = rows.map(row => visible.map(i => row[i]))
  if (format === 'csv') return csv(labels, values)
  return JSON.stringify({ columns: labels, rows: values }, null, 2)
}

export function boundedWidth(width) {
  return Math.max(88, Math.min(720, Math.round(width)))
}

export function fitWidth(label, rows, index) {
  // Approximate text widths in the local grid font without layout reads.
  function measure(value) {
    const text = String(value ?? 'NULL').slice(0, 100)
    return text.length * 7.6 + (text.match(/[^\x00-\x7f]/g)?.length || 0) * 6
  }
  return boundedWidth(Math.max(measure(label) + 78, ...rows.map(row => measure(row[index]) + 40)))
}

export function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function csv(columns, rows) {
  function quote(value) {
    let text = value == null ? '' : String(value)
    if (/^\s*[=+@-]|^[\t\r\n]/.test(text) && typeof value !== 'number') text = "'"+text
    return '"'+text.replaceAll('"','""')+'"'
  }
  return '\uFEFF'+[columns,...rows].map(row => row.map(quote).join(',')).join('\r\n')
}
