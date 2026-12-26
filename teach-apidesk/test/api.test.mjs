import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { gzipSync } from 'node:zlib'
import { start } from '../server/core.mjs'
import * as tool from '../server/tool.mjs'
import {
  compile, curl, field, formatJSON, parseParams, request, samples, withParams, withoutAuth,
} from '../src/api-model.mjs'

async function fixture(t) {
  const server = createServer(async (req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/echo' })
      return res.end()
    }
    if (req.url === '/oversize') {
      res.writeHead(200, { 'content-encoding': 'gzip' })
      return res.end(gzipSync(Buffer.alloc(2 * 1024 * 1024 + 1)))
    }
    if (req.url === '/hang') {
      res.writeHead(200)
      return res.write('still receiving')
    }
    if (req.url === '/binary') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      return res.end(Buffer.from([0, 255, 1]))
    }
    const data = []
    for await (const chunk of req) data.push(chunk)
    res.writeHead(201, { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'] })
    res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(data).toString() }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  return 'http://127.0.0.1:' + server.address().port
}

test('真实示例接口与初始集合逐项匹配，写入不改变下一次 GET', async t => {
  const service = await start({ tool })
  t.after(service.close)
  const env = [field('baseUrl', service.origin + '/demo')]
  async function run(item) {
    return tool.handle({ path: '/api/send', body: compile(item, env), origin: service.origin })
  }
  for (const example of samples) {
    const result = await run(example)
    assert.equal(result.status, example.method === 'POST' ? 201 : 200)
    const json = JSON.parse(result.body)
    if (example.method !== 'GET') assert.equal(json.simulated, true)
    assert.equal(result.bytes, Buffer.byteLength(result.body))
  }
  const { data } = JSON.parse((await run(samples[0])).body)
  assert.equal(data.length, 3)
  assert.equal(data[0].amount, 599)
  assert.equal(data[0].status, 'completed')
  assert.equal((await run(request('x', 'GET', '{{baseUrl}}/v1/orders?limit=101'))).status, 400)
  assert.equal((await run(request('x', 'GET', '{{baseUrl}}/v1/missing'))).status, 404)
})

test('参数表支持重复键、空值、禁用项、中文及环境变量安全编码', () => {
  const rows = parseParams('https://example.org?a=1&a=2&c=中+文&blank=#anchor')
  assert.deepEqual(rows.map(item => item.value), ['1', '2', '中 文', ''])
  rows[0].enabled = false
  const url = withParams('{{baseUrl}}/orders?before=1#anchor', [...rows, field('id', '{{id}}')])
  const output = compile(request('demo', 'GET', url), [field('baseUrl', 'https://example.org'), field('id', 'a&b=c')])
  assert.equal(output.url, 'https://example.org/orders?a=2&c=%E4%B8%AD%20%E6%96%87&blank=&id=a%26b%3Dc#anchor')
  assert.throws(() => compile(request('demo', 'GET', url), []), /baseUrl/)
})

test('保留 JSON 数字精度、重复键及带引号的字符串', () => {
  const raw = '{"id":9007199254740993,"id":1.000,"a":[{},[],true,null,"a: \\"{},\\": b"]}'
  const formatted = formatJSON(raw)
  assert.match(formatted, /"id": 9007199254740993,/)
  assert.match(formatted, /"id": 1[.]000,/)
  assert.deepEqual(JSON.parse(formatted), JSON.parse(raw))
  assert.throws(() => formatJSON('{]'))
})

test('输出 cURL 转义引号，集合快照移除认证字段和常用凭证头', () => {
  const spec = request('test', 'POST', 'https://example.org/order', JSON.stringify({ text: "O'Connor" }))
  Object.assign(spec, { auth: 'Bearer Token', token: 'secret', user: 'me', password: 'pass' })
  spec.headers.push(field('X-API-Key', 'secret'), field('cookie', 'secret'))
  const command = curl(compile(spec, []))
  assert.ok(command.includes("O'\\''Connor"))
  assert.ok(command.includes('Authorization: Bearer secret'))
  const clean = withoutAuth(spec)
  assert.equal(clean.user + clean.token + clean.password, '')
  assert.equal(clean.headers.length, 1)
  assert.equal(spec.token, 'secret')
  spec.headers.push(field('authorization', 'duplicate'))
  assert.throws(() => compile(spec, []), /重复/)
})

test('发送自定义 JSON、Basic 认证和请求头，保留重复 Set-Cookie', async t => {
  const url = await fixture(t)
  const spec = request('test', 'POST', url + '/echo?x=1', '{"a":"{{value}}"}')
  spec.headers.push(field('X-Demo', 'hello'), field('X-Off', 'no', false))
  Object.assign(spec, { auth: 'Basic Auth', user: '用户', password: 'p' })
  const result = await tool.sendRequest(compile(spec, [field('value', '中文')]))
  assert.equal(result.status, 201)
  assert.equal(result.headers.filter(([key]) => key === 'set-cookie').length, 2)
  const echo = JSON.parse(result.body)
  assert.equal(echo.headers.authorization, 'Basic ' + Buffer.from('用户:p').toString('base64'))
  assert.equal(echo.headers['x-demo'], 'hello')
  assert.equal(echo.headers['x-off'], undefined)
  assert.equal(echo.headers['content-type'], 'application/json')
  assert.equal(echo.body, '{"a":"中文"}')
  assert.equal(echo.url, '/echo?x=1')
  assert.ok(result.ms >= result.ttfb)
  const local = await tool.sendRequest({ ...compile(spec, [field('value', '中文')]), url: url + '/demo/echo' }, undefined, url)
  assert.equal(JSON.parse(local.body).headers.authorization, undefined)
})

test('返回重定向本身，二进制正文转 Base64，HEAD 没有正文', async t => {
  const url = await fixture(t)
  const get = path => tool.sendRequest({ url: url + path, method: 'GET' })
  assert.equal((await get('/redirect')).status, 302)
  const binary = await get('/binary')
  assert.ok(binary.binary)
  assert.equal(binary.body, 'AP8B')
  assert.equal((await tool.sendRequest({ url, method: 'HEAD' })).bytes, 0)
})

test('在读取正文阶段仍可取消，拒绝过大解压结果与超时', async t => {
  const url = await fixture(t)
  const req = { method: 'GET', url: url + '/hang', timeoutMs: 1000 }
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 60)
  await Promise.all([
    assert.rejects(tool.sendRequest(req, controller.signal), /取消/),
    assert.rejects(tool.sendRequest(req), /超时/),
    assert.rejects(tool.sendRequest({ method: 'GET', url: url + '/oversize' }), /2 MiB/),
  ])
})

test('限制目标协议、工作台私有路由、方法、请求头、正文和超时', async () => {
  const origin = 'http://127.0.0.1:4311'
  for (const invalid of [
    { url: 'file:///tmp/invalid' }, { url: 'ftp://example.org' }, { url: 'http://u:p@example.org' },
    { url: origin }, { url: origin + '/demo/../api/send' }, { url: 'http://127.0.0.1:4312/' },
    { method: 'TRACE' }, { timeoutMs: 1 }, { body: 'get body' },
    { method: 'PUT', body: 'x'.repeat(524289) },
    { headers: [field('Host', 'example.org')] }, { headers: [field('Connection', 'close')] },
    { headers: [field('X-Header', 'one\ntwo')] },
  ]) {
    const body = { url: origin + '/demo/test', method: 'GET', ...invalid }
    await assert.rejects(tool.handle({ path: '/api/send', origin, body }), { status: 400 })
  }
})
