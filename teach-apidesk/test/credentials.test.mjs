import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authProfile, authTarget, sameTarget } from '../src/api-credentials.mjs'
import { field, request } from '../src/api-model.mjs'

const environment = { name: 'QA', variables: [field('baseUrl', 'https://qa.example.invalid')] }
test('仅加密认证信息和环境、来源，排除地址参数、请求头、正文及其他认证方式', () => {
  const spec = {
    ...request('sample', 'POST', '{{baseUrl}}/order?code=PRIVATE', 'PRIVATE'),
    headers: [field('header', 'PRIVATE')],
    auth: 'Bearer Token',
    token: 'test-value',
    user: 'PRIVATE',
    password: 'PRIVATE',
  }
  const target = authTarget(spec, environment)
  const data = authProfile(spec, target)
  assert.equal(data.origin, 'https://qa.example.invalid')
  assert.equal(data.token, 'test-value')
  assert.ok(!JSON.stringify(data).includes('PRIVATE'))
  assert.deepEqual(authProfile({ ...spec, auth: 'Basic Auth', user: 'user', password: 'pw' }, target), {
    ...target,
    auth: 'Basic Auth',
    user: 'user',
    password: 'pw',
    token: '',
  })
  for (const token of ['', '{{secret}}', 'x\nvalue'])
    assert.equal(authProfile({ ...spec, token }, target), null)
  assert.equal(authProfile(spec, null), null)
})
test('来源绑定协议、主机、端口及环境；拒绝重定向式歧义地址、空变量和内联凭证', () => {
  const target = (url, env = environment) => authTarget(request('', 'GET', url), env)
  const saved = target('{{baseUrl}}/orders')
  assert.ok(sameTarget(saved, target('https://QA.example.invalid:443/products?count=24')))
  for (const url of [
    'https://qa.example.invalid:8080',
    'https://prod.example.invalid',
    'http://qa.example.invalid',
  ])
    assert.ok(!sameTarget(saved, target(url)))
  for (const url of [
    'https://example.invalid\\@qa.example.invalid',
    'https://user:pass@qa.example.invalid',
    'https://127.1/',
    '{{missing}}',
    '',
  ])
    assert.equal(target(url), null)
  assert.ok(!sameTarget(saved, target('{{baseUrl}}', { ...environment, name: '生产' })))
  assert.ok(!sameTarget(saved, target('{{baseUrl}}', { ...environment, builtin: true, id: 'local' })))
})
