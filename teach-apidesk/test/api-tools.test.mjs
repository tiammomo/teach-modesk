import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCurl } from '../src/api-curl.mjs'
import {
  compile, curl, field, hasSensitiveFields, request, syncParams, withoutAuth,
} from '../src/api-model.mjs'

const target = 'https://api.example.org/v1/items'

test('Bash 续行、引号、重复参数、分隔符和不跟随跳转的提示', () => {
  const input = [
    "curl --location --url='" + target + "?tag=a&tag=b' ",
    ' -XPOST -H "Content-Type: application/json" ',
    " --header 'X-Example: foo:bar' --header 'Authorization: Bearer ephemeral' ",
    ' --data-raw "{\\"text\\":\\"中 文\\"}" --max-time=10',
  ].join('\\\r\n')
  const { spec, origin, count, warnings } = parseCurl(input)
  assert.equal(spec.method, 'POST')
  assert.equal(origin, 'https://api.example.org')
  assert.equal(spec.bodyType, 'JSON')
  assert.equal(spec.body, '{"text":"中 文"}')
  assert.equal(spec.timeout, 10)
  assert.equal(spec.auth, 'Bearer Token')
  assert.equal(count, 3)
  assert.equal(spec.headers[1].value, 'foo:bar')
  assert.deepEqual(spec.params.map(r => r.value), ['a', 'b'])
  assert.equal(compile(spec, []).headers.at(-1).value, 'Bearer ephemeral')
  assert.ok(warnings.some(w => w.includes('跟随')))
  assert.ok(!JSON.stringify(warnings).includes('ephemeral'))
  assert.ok(!JSON.stringify(withoutAuth(spec)).includes('ephemeral'))
})

test('ApiDesk 导出的 JSON、HEAD 和文字请求能保留引号、换行及单引号中的字面量', () => {
  const json = request('a', 'PATCH', target, JSON.stringify({ text: "O'Connor", price: '$5' }, null, 2))
  const text = { ...request('b', 'PUT', target), bodyType: '文本', body: '@literal\nABC' }
  for (const item of [json, text, request('c', 'HEAD', target)]) {
    const raw = compile(item, [])
    const { spec } = parseCurl(curl(raw))
    assert.deepEqual(compile(spec, []), raw)
  }
})

test('URL 编码表单保留重复键和空值，逐字段展开变量并跳过禁用项', () => {
  const spec = request('store', 'POST', target)
  spec.bodyType = '表单'
  spec.form = [
    field('name', '中 文'), field('tag', 'a'), field('tag', '{{value}}'),
    field('skip', 'private', false), field('empty', ''), field('a&b', 'a+b'),
  ]
  const payload = compile(spec, [field('value', 'a&b=c')])
  assert.equal(payload.body, 'name=%E4%B8%AD+%E6%96%87&tag=a&tag=a%26b%3Dc&empty=&a%26b=a%2Bb')
  assert.deepEqual(payload.headers.at(-1), { key: 'Content-Type', value: 'application/x-www-form-urlencoded' })
  const restored = parseCurl(curl(payload)).spec
  assert.equal(restored.bodyType, '表单')
  assert.deepEqual(compile(restored, []), payload)
})

test('组合 -d、--data-urlencode，保留非规范编码及 --json 默认头', () => {
  const form = parseCurl('curl ' + target + " -dtag=abc --data-urlencode 'tag=a & b'").spec
  assert.equal(form.bodyType, '表单')
  assert.deepEqual(form.form.map(f => f.value), ['abc', 'a & b'])
  const raw = parseCurl("curl -d 'a=%2f' " + target)
  assert.equal(raw.spec.bodyType, '文本')
  assert.equal(compile(raw.spec, []).body, 'a=%2f')
  assert.ok(raw.warnings.length)
  const json = parseCurl("curl --json '{\"id\":123}' " + target)
  assert.equal(json.spec.bodyType, 'JSON')
  assert.equal(json.count, 2)
})

test('拒绝 shell 扩展、多条命令、变量窃取和文件参数', () => {
  for (const arg of [
    '> output', '| command', '; command', '\ncurl ' + target, '&& command',
    '-d "$(command)"', '-H "X-Token: $TOKEN"', '-d \x60command\x60', "-d '{{secret}}'",
    '--data @payload', '-H @headers', '--data-binary @-', '--json @file', '--data-urlencode field@file',
    '--config file', '-F field=@file', '--upload-file file', '-b cookies.txt', '-o output',
    '--header "X-Test: line\nnext"', '--header "X: unclosed', '-d broken\\', '--data=abc\x00',
    '-H "Content-Type: multipart/form-data"', '--insecure', '--next', '--unknown', '-X TRACE',
    '--max-time -1', '--max-time 120', '-X GET -d a=b', '-I -X POST',
    '-u a:b -H "Authorization: Bearer bad"', '--request', '--url ' + target,
  ]) assert.throws(() => parseCurl('curl ' + target + ' ' + arg), Error, arg)
  for (const input of ['something', 'curl', 'curl file:///demo', 'curl https://user:pass@host',
    'curl ' + target + '?a=%7B%7Btoken%7D%7D', 'curl ' + 'x'.repeat(262145)]) {
    assert.throws(() => parseCurl(input), Error, input.slice(0, 60))
  }
})

test('Basic、Cookie、密钥头仅保留在当前标签；提交前识别常见明文凭证', () => {
  const { spec } = parseCurl("curl -u 'alice:test:secret' -b 'session=abc' -H 'X-API-Key: secret' " + target)
  assert.equal(spec.password, 'test:secret')
  const saved = withoutAuth(spec)
  assert.equal(saved.headers.length, 0)
  assert.equal(saved.user + saved.password, '')
  assert.equal(spec.replay, false)
  assert.equal(hasSensitiveFields(parseCurl("curl '" + target + "?api_key=value'").spec), true)
  assert.equal(hasSensitiveFields(parseCurl('curl ' + target + ' -d password=value').spec), true)
  assert.equal(hasSensitiveFields(request('x', 'POST', target, '{"data":{"accessToken":"x"}}')), true)
  assert.equal(hasSensitiveFields(request('x', 'POST', target, '{"password":"{{pass}}"}')), false)
})

test('地址栏编辑保留同名参数的说明及已取消勾选的行', () => {
  const params = [field('k', 'a'), field('hidden', 'x', false), field('k', 'b')]
  params[0].note = '首选'
  params[2].note = '备选'
  const result = syncParams(target + '?k=1&k=2', params)
  assert.equal(result[0].note, '首选')
  assert.equal(result[1].enabled, false)
  assert.equal(result[2].note, '备选')
  assert.equal(result[2].value, '2')
})

test('文本中的 JSON、片段凭据和过长地址也受保护', () => {
  const raw = { ...request('request', 'POST', target), bodyType: '文本', body: '{"password":"x"}' }
  assert.equal(hasSensitiveFields(raw), true)
  assert.equal(hasSensitiveFields(request('request', 'GET', target + '#access_token=secret')), true)
  assert.throws(() => compile(request('request', 'GET', target + '/'.repeat(8192)), []), /8192/)
})
