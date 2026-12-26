import test from 'node:test'
import assert from 'node:assert/strict'
import { courses } from '../classroom/catalog.mjs'
import {
  builtins,
  presets,
  allTools,
  validateDraft,
  moveItem,
  restoreSuites,
  importSuite,
  exportSuite,
  searchTools,
  readSuites,
  previewKey,
} from '../classroom/suites.mjs'

test('三个内置组合覆盖全部稳定工具 ID，默认展示常用开发工具', () => {
  assert.deepEqual(
    presets.map((s) => s.list.length),
    [4, 6, 7],
  )
  assert.equal(new Set(presets.map((s) => s.id)).size, 3)
  assert.deepEqual([...allTools.list].sort(), courses.map((c) => c.id).sort())
  assert.deepEqual(presets[0].list, ['api', 'data', 'dev', 'git'])
  assert.equal(restoreSuites(null).current, 'start')
  for (const suite of builtins) assert.doesNotThrow(() => validateDraft(suite))
  assert.deepEqual(searchTools(' DB   SQL '), ['data'])
  assert.deepEqual(searchTools('TrAce 503'), ['log'])
  assert.deepEqual(searchTools('ssh', ['git', 'dev']), [])
})

test('迁移预览版记录，仅保留已知工具、合法名称、有效 ID', () => {
  const id = 'user-' + crypto.randomUUID()
  const valid = { id, name: '后端实验', list: ['api', 'data', 'log'] }
  const bad = { ...valid, id: 'user-' + crypto.randomUUID(), name: '未知', list: ['other'] }
  const input = { current: id, mine: [bad, valid, { ...valid, name: '重复' }, { ...valid, id: 'all' }] }
  const data = readSuites({ getItem: (k) => (k === previewKey ? JSON.stringify(input) : null) })
  assert.deepEqual(data, { current: id, mine: [valid] })
  assert.equal(restoreSuites({ current: '__proto__' }).current, 'start')
  assert.deepEqual(
    readSuites({
      getItem: () => {
        throw Error('storage')
      },
    }),
    { current: 'start', mine: [] },
  )
})

test('自定义组合只读名称和工具 ID，导入导出保留跨组顺序', () => {
  const draft = { name: '数据排查', list: ['api', 'data', 'queue', 'gpu'] }
  const exported = exportSuite({
    ...draft,
    url: 'secret',
    token: 'secret',
    done: true,
    mode: 'full',
    id: 'other',
  })
  assert.equal(exported.includes('secret'), false)
  const malicious = { ...JSON.parse(exported), id: 'other', url: 'https://example.invalid', mode: 'full' }
  assert.deepEqual(importSuite(JSON.stringify(malicious)), draft)
  assert.deepEqual(moveItem(draft.list, 2, 0), ['queue', 'api', 'data', 'gpu'])
  assert.deepEqual(moveItem(draft.list, 0, -1), draft.list)
  assert.throws(() => importSuite(exported + ' '.repeat(16384)))
  assert.throws(() => importSuite('{'))
  assert.throws(() => importSuite('{"format":"desk-classroom-1"}'))
  for (const list of [null, [], ['unknown'], ['api', 'api'], ['__proto__'], ['constructor'], [7]]) {
    assert.throws(() => importSuite(JSON.stringify({ ...malicious, list })))
  }
  assert.throws(() => validateDraft({ ...draft, name: ' 开发工具 ' }, builtins))
  assert.throws(() => validateDraft({ ...draft, name: '  ' }))
})

test('内置组合改名后仍保留同名的原有组合、工具顺序和当前选择', () => {
  const id = 'user-' + crypto.randomUUID()
  const custom = { id, name: '开发工具', list: ['git', 'api'] }
  const other = { id: 'user-' + crypto.randomUUID(), name: '开发工具(自定义)', list: ['log'] }
  const result = restoreSuites({ current: id, mine: [custom, other] })
  assert.deepEqual(result, { current: id, mine: [{ ...custom, name: '开发工具（自定义 2）' }, other] })
  assert.deepEqual(restoreSuites(result), result)
})
