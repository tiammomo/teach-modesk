import { test } from 'node:test'
import assert from 'node:assert/strict'
import { columnChoices, columnLabels, matchRows, searchRows, sortRows, valueLabel } from '../src/dbResults.js'

test('按位置区分同名列，精确筛选保留 SQL 值类型', () => {
  assert.deepEqual(columnLabels(['id','id','', 'city']), ['id（第 1 列）','id（第 2 列）','第 3 列','city'])
  const values = [null, 'NULL', '', '空字符串', 0, '0', false, 'false', '上海', '上海 ']
  const rows = values.map(value => ['上海', value])
  assert.equal(new Set(values.map(valueLabel)).size, values.length)
  for (const value of values) {
    assert.deepEqual(matchRows(rows, new Map([[1, new Set([value])]])), [['上海', value]])
  }
})

test('同列多选、跨列交集与全列搜索共用一组行，当前列可继续扩选或取消零匹配项', () => {
  const rows = [['A1','上海','运输中'], ['a2','上海','待发货'], ['A3','杭州','已完成'], ['B4','上海','待发货']]
  const searched = searchRows(rows,'a')
  const filters = new Map([[1,new Set(['上海'])], [2,new Set(['待发货','已完成'])]])
  assert.deepEqual(matchRows(searched, filters), [rows[1]])
  const choices = columnChoices(searched, filters, 2)
  assert.deepEqual(choices.map(({value,count}) => [value,count]), [['运输中',1],['待发货',1],['已完成',0]])
  assert.equal(filters.size, 2)
  assert.deepEqual(columnChoices(rows, filters, 2).map(item => item.count), [2,1,0])
})

test('排序保持原始查询顺序可恢复，NULL 在两种方向均排在末尾', () => {
  const rows = [[4],[null],[1],[18]]
  assert.deepEqual(sortRows(rows,0,true), [[1],[4],[18],[null]])
  assert.deepEqual(sortRows(rows,0,false), [[18],[4],[1],[null]])
  assert.deepEqual(sortRows(rows,-1,false), [[4],[null],[1],[18]])
})
