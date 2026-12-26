import assert from 'node:assert/strict'
import test from 'node:test'
import { arrange, backgroundTabs, readBench, benchLink, switchTab } from '../classroom/bench.mjs'

test('联查只接受 2 至 4 个不重复的课堂 ID，拒绝未知地址和重复参数', () => {
  assert.deepEqual(readBench('?tools=dev,data,gpu&url=http://example.invalid'), ['dev', 'data', 'gpu'])
  assert.equal(benchLink(['api', 'shell']), '/bench/?tools=api,shell')
  for (const bad of [
    '',
    'api',
    'api,api',
    'api,',
    'api,data,dev,git,shell',
    'api,__proto__',
    'constructor,dev',
    'api,https://example.invalid',
    'api,%00data',
    'api,log&tools=dev,git',
  ])
    assert.equal(readBench('?tools=' + bad), null, bad)
})
test('两个工具始终不同，切换、交换和编辑不移动其他工作台的 DOM 节点', () => {
  const initial = arrange([], ['api', 'data', 'git', 'log'], 'api', 'data', 'api')
  const selected = switchTab(initial, 'data')
  assert.equal(selected.right, 'data')
  assert.equal(selected.active, 'data')
  const third = switchTab(selected, 'log')
  assert.deepEqual(third.mounted, ['api', 'data', 'log'])
  assert.equal(third.left, 'api')
  assert.equal(third.right, 'log')
  const fourth = switchTab(third, 'git')
  const prior = switchTab(fourth, 'data')
  assert.deepEqual(prior.mounted, ['api', 'data', 'log', 'git'])
  assert.equal(prior.right, 'data')
  assert.equal(switchTab(prior, 'none'), prior)
  const changed = arrange(prior.mounted, ['data', 'log', 'shell'], 'data', 'log', 'git')
  assert.deepEqual(changed, {
    tools: ['data', 'log', 'shell'],
    mounted: ['data', 'log'],
    active: 'data',
    left: 'data',
    right: 'log',
  })
})

test('单栏只挂载可见工具，释放后台后切回可重新加载', () => {
  const tools = ['api', 'data', 'log']
  const first = arrange([], tools, 'api', 'data', 'api', true)
  assert.deepEqual(first.mounted, ['api'])
  const log = switchTab(first, 'log', true)
  assert.deepEqual(log.mounted, ['api', 'log'])
  assert.deepEqual(backgroundTabs(log, true), ['api'])
  const db = switchTab({ ...log, mounted: ['log'] }, 'data', true)
  assert.deepEqual(db.mounted, ['log', 'data'])
  assert.deepEqual(backgroundTabs(db, false), [])
  assert.deepEqual(backgroundTabs(db, true), ['log'])
})
