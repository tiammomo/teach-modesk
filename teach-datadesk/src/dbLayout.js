export function newLayout() {
  return {
    hidden: [], widths: {}, page: 1, pageSize: 25, scrollLeft: 0, scrollTop: 0,
    filter: '', filters: new Map(), conditions: { items: [], any: false },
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

// Never pass driver DECIMAL/BIGINT strings through Number. Expand scientific
// notation with bounded exponents so comparisons also work for small JS floats.
export function decimalParts(value) {
  if (typeof value !== 'string' && !Number.isFinite(value)) return null
  const text = String(value)
  const parts = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(text)
  if (!parts) return null
  const [, sign, whole, fraction = '', exponent = 0] = parts
  const digits = whole + fraction
  if (!digits) return null
  if (!/[1-9]/.test(digits)) return { sign: 1, units: '', decimals: '' }
  const point = whole.length + Number(exponent)
  const unsigned = point <= 0 ? '0.' + '0'.repeat(-point) + digits :
    point >= digits.length ? digits.padEnd(point, '0') : digits.slice(0,point) + '.' + digits.slice(point)
  const [units, decimals = ''] = unsigned.split('.')
  return { sign: sign === '-' ? -1 : 1, units: units.replace(/^0+/, ''), decimals }
}

// Database drivers often send DECIMAL and BIGINT values as strings. Compare
// their digit groups without rounding long identifiers through Number().
export function compareCells(a, b, parts = decimalParts) {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  const x = parts(a)
  const y = parts(b)
  return x && y ? compareDecimal(x,y) : collator.compare(String(a),String(b))
}

export function compareDecimal(x,y) {
  if (x.sign !== y.sign) return x.sign - y.sign
  const { sign } = x
  const m = x.units, n = y.units
  if (m.length !== n.length) return sign * (m.length - n.length)
  if (m !== n) return sign * (m < n ? -1 : 1)
  const left = x.decimals, right = y.decimals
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

export function fitWidth(label, rows, index, limit = 720) {
  // Approximate text widths in the local grid font without layout reads.
  function measure(value) {
    const text = String(value ?? 'NULL').slice(0, 100)
    return text.length * 7.6 + (text.match(/[^\x00-\x7f]/g)?.length || 0) * 6
  }
  // Initial layout caps widths at 272px. A single long value is enough
  // to establish that cap. Explicit auto-fit still measures up to 720px.
  let width = measure(label) + 78
  for (const row of rows) {
    if (width >= limit) break
    width = Math.max(width, measure(row[index]) + 40)
  }
  return boundedWidth(Math.min(limit, width))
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
