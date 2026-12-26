import { decimalParts, compareDecimal } from './dbLayout.js'

export const maxRules = 8
export const maxInput = 256
export const operators = {
  contains: '包含',
  excludes: '不包含',
  starts: '开头是',
  ends: '结尾是',
  text: '文本等于',
  eq: '数值 =',
  gt: '数值 >',
  gte: '数值 ≥',
  lt: '数值 <',
  lte: '数值 ≤',
  range: '数值介于',
  null: '是 NULL',
  present: '不是 NULL',
  empty: '是空字符串',
  filled: '有内容',
}

const noInput = new Set(['null', 'present', 'empty', 'filled'])
const numeric = new Set(['eq', 'gt', 'gte', 'lt', 'lte', 'range'])
export const needsValue = (op) => !noInput.has(op)
export const isNumeric = (op) => numeric.has(op)

export function ruleError(rule) {
  if (!Object.hasOwn(operators, rule.op)) return '请选择比较方式'
  if (!needsValue(rule.op)) return ''
  if (rule.value.length > maxInput || (rule.op === 'range' && rule.upper.length > maxInput))
    return '比较值过长'
  if (!isNumeric(rule.op)) return rule.value.length ? '' : '请输入文本'
  const left = decimalParts(rule.value.trim())
  const right = rule.op === 'range' ? decimalParts(rule.upper.trim()) : left
  if (left === null || right === null) return '请输入有效数字'
  if (compareDecimal(left, right) > 0) return '下限不能高于上限'
  return ''
}

function compile({ op, value, upper }) {
  if (op === 'null') return (cell) => cell === null
  if (op === 'present') return (cell) => cell !== null
  if (op === 'empty') return (cell) => cell === ''
  if (op === 'filled') return (cell) => cell !== null && cell !== ''
  if (numeric.has(op)) {
    const low = decimalParts(value.trim())
    const high = op === 'range' ? decimalParts(upper.trim()) : null
    return (cell) => {
      const number = decimalParts(cell)
      if (number === null) return false
      const cmp = compareDecimal(number, low)
      if (op === 'range') return cmp >= 0 && compareDecimal(number, high) <= 0
      if (op === 'eq') return cmp === 0
      if (op === 'lt') return cmp < 0
      if (op === 'lte') return cmp <= 0
      if (op === 'gt') return cmp > 0
      return cmp >= 0
    }
  }
  const term = value.toLowerCase()
  return (cell) => {
    if (cell === null) return false
    const text = String(cell).toLowerCase()
    if (op === 'text') return text === term
    if (op === 'starts') return text.startsWith(term)
    if (op === 'ends') return text.endsWith(term)
    if (op === 'excludes') return !text.includes(term)
    return text.includes(term)
  }
}

// The group is ANDed with the keyword and exact-value facets. Applying it
// before computing facet counts keeps the preview in sync with the grid.
export function ruleRows(rows, { items, any }) {
  if (!items.length) return rows
  if (items.some(ruleError)) return []
  const tests = items.map((rule) => {
    const accepts = compile(rule)
    return (row) => accepts(row[rule.column])
  })
  return rows.filter((row) => (any ? tests.some((test) => test(row)) : tests.every((test) => test(row))))
}

export function describeRules(group, labels) {
  return group.items
    .map(({ column, op, value, upper }) =>
      [labels[column], operators[op], needsValue(op) ? value : '', op === 'range' ? '至 ' + upper : '']
        .filter(Boolean)
        .join(' '),
    )
    .join(group.any ? ' 或 ' : ' 且 ')
}
