import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, request, field } from '../src/api-model.mjs'
import { initialEnvironments, copyEnvironment, serializeTemplates, restoreTemplates } from '../src/api-environments.mjs'

test('复制环境和存储仅保留名称结构，重新打开时分配独立 ID 且不带变量值', () => {
  const envs = initialEnvironments('http://localhost/demo')
  const draft = { id: 'unique', name: '联调', variables: [field('baseUrl','http://localhost:15311'), field('token','private')] }
  envs.push(draft)
  const copy = copyEnvironment(draft, envs)
  assert.notEqual(copy.id, draft.id)
  assert.equal(copy.remember, false)
  assert.deepEqual(copy.variables, [field('baseUrl'), field('token')])
  assert.equal(serializeTemplates(envs), '[]')
  draft.remember = true
  const raw = serializeTemplates(envs)
  assert.deepEqual(JSON.parse(raw), [{ name:'联调', keys:['baseUrl','token'] }])
  const [restored] = restoreTemplates(raw, envs.slice(0,2))
  assert.notEqual(restored.id, draft.id)
  assert.deepEqual(restored.variables, copy.variables)
  assert.throws(() => compile(request('test', 'GET', '{{baseUrl}}/items'), restored.variables), /baseUrl/)
})

test('忽略存储中附带的额外字段、重复名称与非法模板', () => {
  const defaults = initialEnvironments('http://localhost/demo')
  const restored = restoreTemplates(JSON.stringify([
    { name:'本地示例', keys:['fake'] }, { name:'坏键', keys:['a b'] },
    { name:'重复键', keys:['one', 'one'] }, null,
    { name:'联调', id:'local', active:true, keys:['token'], variables:[field('token','secret')] },
    { name:'联调', keys:['duplicate'] },
  ]), defaults)
  assert.equal(restored.length, 1)
  assert.notEqual(restored[0].id, 'local')
  assert.deepEqual(restored[0].variables, [field('token')])
  assert.deepEqual(restoreTemplates('invalid', defaults), [])
})

test('本机启动默认开发环境不预填地址，使用地址变量前必须配置', () => {
  const [dev, sample] = initialEnvironments('http://localhost/demo', true)
  assert.equal(dev.id, 'development')
  assert.deepEqual(dev.variables, [field('baseUrl')])
  assert.throws(() => compile(request('test', 'GET', '{{baseUrl}}/items'), dev.variables), /baseUrl/)
  assert.equal(sample.id, 'local')
  assert.deepEqual(sample.variables, [field('baseUrl','http://localhost/demo')])
})
