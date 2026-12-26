import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeRules, ruleError, ruleRows } from '../src/dbConditions.js'
import { sortRows, matchRows, columnChoices, searchRows } from '../src/dbResults.js'
import { newLayout, layoutForRun } from '../src/dbLayout.js'

const rule = (column, op, value = '', upper = '') => ({ column, op, value, upper })
const matches = (rows, ...items) => ruleRows(rows, { items, any: false })

test('数字边界保留长整数、十进制精度及极小原生数字，不把空值和布尔值当作零', () => {
  const lo = '9007199254740992.000001',
    hi = '9007199254740992.000002'
  const rows = [
    '9007199254740992',
    lo,
    hi,
    '9007199254740993',
    '-0.000',
    0,
    1e-8,
    '-2.01',
    'abc',
    false,
    null,
    '',
  ].map((x) => [x])
  assert.deepEqual(matches(rows, rule(0, 'range', lo, hi)), rows.slice(1, 3))
  assert.deepEqual(matches(rows, rule(0, 'eq', '0')), rows.slice(4, 6))
  assert.deepEqual(sortRows([['1.02e-6'], [1e-8], ['0.0000002'], ['-0.0']], 0, true), [
    ['-0.0'],
    [1e-8],
    ['0.0000002'],
    ['1.02e-6'],
  ])
  assert.deepEqual(matches(rows, rule(0, 'lt', '-2')), rows.slice(7, 8))
  assert.deepEqual(matches(rows, rule(0, 'gte', hi)), rows.slice(2, 4))
  assert.deepEqual(matches(rows, rule(0, 'gt', '0'), rule(0, 'lte', '0.00000001')), [[1e-8]])
})

test('校验不完整、倒置范围、非法和畸大数字，任何匹配模式都不会绕过输入校验', () => {
  for (const invalid of ['', '.', '1-2', '0x01', 'Infinity', 'NaN', '1e99999', '  ', 'e1', '1'.repeat(1025)])
    assert.ok(ruleError(rule(0, 'gt', invalid)))
  assert.equal(ruleError(rule(0, 'range', ' -.2 ', '+2.0')), '')
  assert.match(ruleError(rule(0, 'range', '2', '1')), /下限/)
  assert.ok(ruleError(rule(0, 'contains')))
  assert.ok(ruleError(rule(0, 'toString')))
  assert.deepEqual(ruleRows([[1]], { items: [rule(0, 'gt', '0'), rule(0, 'lt')], any: true }), [])
})

test('文本比较忽略大小写且按原文匹配，NULL、文本 NULL、空串及布尔值互相可区分', () => {
  const rows = [[null], ['NULL'], [''], ['Ab*C'], [false]]
  assert.deepEqual(matches(rows, rule(0, 'null')), [[null]])
  assert.deepEqual(matches(rows, rule(0, 'text', 'null')), [['NULL']])
  assert.deepEqual(matches(rows, rule(0, 'empty')), [['']])
  assert.deepEqual(matches(rows, rule(0, 'filled')), [['NULL'], ['Ab*C'], [false]])
  assert.deepEqual(matches(rows, rule(0, 'present')), rows.slice(1))
  assert.deepEqual(matches(rows, rule(0, 'excludes', '*')), [['NULL'], [''], [false]])
  assert.deepEqual(matches(rows, rule(0, 'contains', 'B*'), rule(0, 'starts', 'a'), rule(0, 'ends', 'c')), [
    ['Ab*C'],
  ])
})

test('组合条件与全列关键词和勾选条件取交集，精确选项计数、预览与结果一致', () => {
  const rows = [
    [1, 'A', '上海'],
    [2, 'B', '上海'],
    [3, 'A', '杭州'],
    [4, 'A', '上海'],
  ]
  const items = [rule(0, 'lt', '3'), rule(1, 'text', 'A')]
  assert.deepEqual(matches(rows, ...items), [rows[0]])
  const group = { items, any: true }
  const preview = ruleRows(searchRows(rows, '上海'), group)
  const facets = new Map([[1, new Set(['A'])]])
  assert.deepEqual(matchRows(preview, facets), [rows[0], rows[3]])
  assert.deepEqual(
    columnChoices(preview, facets, 1).map((x) => x.count),
    [2, 1],
  )
  assert.equal(describeRules(group, ['序号', '班级']), '序号 数值 < 3 或 班级 文本等于 A')
  const tab = newLayout()
  tab.conditions = group
  assert.equal(ruleRows(rows, layoutForRun(['a'], ['a'], tab, true).conditions), rows)
})
