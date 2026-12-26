import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byId, courses, simulators } from '../classroom/catalog.mjs'
import { storeKey, restore, readPreferences, rememberTools } from '../classroom/progress.mjs'

test('17 个工具都有唯一工作入口，目录只提供工具信息', () => {
  assert.equal(courses.length, 17)
  assert.equal(Object.keys(byId).length, courses.length)
  for (const tool of courses) {
    assert.equal(byId[tool.id], tool)
    assert.match(tool.id, /^[a-z]+$/)
    assert.match(tool.color, /^#[a-f0-9]{6}$/)
    for (const key of ['title', 'name', 'icon', 'summary', 'tag']) assert.ok(tool[key])
    for (const key of ['goal', 'steps', 'minutes', 'question', 'answer', 'reason', 'live'])
      assert.equal(Object.hasOwn(tool, key), false)
    assert.doesNotMatch(tool.summary, /课程|练习|教学|实训/)
  }
  for (const id of simulators) assert.ok(Object.hasOwn(byId, id))
})

test('损坏或无法读取本地存储时仍能使用工作台，过滤未知 ID、原型属性和重复项', () => {
  for (const getItem of [
    () => '{',
    () => {
      throw Error()
    },
  ])
    assert.deepEqual(readPreferences({ getItem }), restore())
  assert.deepEqual(
    restore({ recent: ['api', 'constructor', '__proto__', 'api', 2], stars: 'queue', theme: [] }),
    { ...restore(), recent: ['api'] },
  )
})

test('旧版本仅继承收藏、最近使用和主题，不修改原存档，新设置优先', () => {
  const old = {
    theme: 'dark',
    stars: ['api', 'api'],
    recent: ['data', 'dev'],
    recentLocal: ['data'],
    done: ['queue'],
    track: 'order',
    token: 'example',
  }
  const data = new Map([['moyuan.classroom.v1', JSON.stringify(old)]])
  const storage = { getItem: (key) => data.get(key) ?? null }
  assert.deepEqual(readPreferences(storage), { theme: 'dark', stars: ['api'], recent: ['data', 'dev'] })
  data.set(storeKey, JSON.stringify({ stars: ['log', 'bad'], theme: 'light' }))
  assert.deepEqual(readPreferences(storage), { theme: 'light', stars: ['log'], recent: [] })
  assert.deepEqual(JSON.parse(data.get('moyuan.classroom.v1')), old)
})

test('最近打开仅记录成功打开的本机工具 ID，同工具的内嵌页和联查覆盖先前的本机入口', () => {
  const prefs = restore({
    recent: ['dev', 'api', 'log'],
    recentLocal: ['api', 'api', 'log', 'git', '__proto__', 'http://localhost/'],
  })
  assert.deepEqual(prefs.recentLocal, ['api'])
  const local = rememberTools(prefs, ['dev'], true)
  assert.deepEqual(local.recentLocal, ['dev', 'api'])
  const inside = rememberTools(local, ['api'])
  assert.deepEqual(inside.recent, ['api', 'dev', 'log'])
  assert.deepEqual(inside.recentLocal, ['dev'])
  const bench = rememberTools(local, ['api', 'api', 'dev'])
  assert.deepEqual(bench, { stars: [], recent: ['api', 'dev', 'log'], theme: '' })
})
