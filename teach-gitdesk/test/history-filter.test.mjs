import test from 'node:test'
import assert from 'node:assert/strict'
import { filterCommits, invalidRange, emptyFilters } from '../src/history.mjs'
import { demoOverview } from '../src/demo.mjs'

const { commits, refs } = demoOverview()
const find = (filters, term = '') => filterCommits(commits, refs, term, { ...emptyFilters, ...filters }).map(c => c.hash)

test('作者、合并类型、引用和关键词共同约束已载入的提交，沿用原提交顺序', () => {
  assert.deepEqual(find({ kind: 'merge' }), ['ee4f5b8'])
  assert.equal(find({ kind: 'single' }).length, commits.length - 1)
  assert.deepEqual(find({ author: '周屿', kind: 'merge', ref: 'remotes' }, ' EE4 '), ['ee4f5b8'])
  assert.deepEqual(find({ author: '周', kind: 'merge' }), [])
  assert.deepEqual(find({ ref: 'tags' }), ['739c811', 'd9c1db3'])
  assert.deepEqual(find({ ref: 'heads' }), ['b842a90', 'e94b500', 'f53a9a9'])
  assert.deepEqual(find({ ref: 'tags', from: '2026-12-25' }), ['739c811'])
  assert.deepEqual(find({ from: '2026-12-25', until: '2026-12-25', author: '林知夏' }), ['3839aef', 'f53a9a9'])
  assert.deepEqual(find({ until: '2026-12-23', kind: 'single' }), ['d036b92'])
  assert.equal(find({}).length, 11)
})

test('时间范围按日志记录的日期包含两端，时区换日与非法倒序不会误报', () => {
  const examples = ['2026-12-25T23:59:59-11:00', '2026-12-26T00:00:00+12:00'].map(time => ({ ...commits[0], time }))
  const filters = { ...emptyFilters, from: '2026-12-26', until: '2026-12-26' }
  assert.equal(invalidRange(filters), false)
  assert.deepEqual(filterCommits(examples, [], '', filters), [examples[1]])
  assert.equal(invalidRange({ ...filters, from: '2026-12-27' }), true)
  assert.deepEqual(find({ ...filters, until: '2026-11-30' }), [])
})
