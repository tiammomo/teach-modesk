import test from 'node:test'
import assert from 'node:assert/strict'
import { createChecks, evaluateChecks, parsePayload } from '../src/response-checks.mjs'

function run(body, fields, status = 200, target = '2xx', binary = false) {
  return evaluateChecks({ status: target, fields }, status, parsePayload({ body, binary }))
}
const exists = path => ({ path, operator: 'exists' })
const equals = (path, expected) => ({ path, expected, operator: 'equals' })

test('校验规则按标签独立，状态码可精确匹配或匹配类别', () => {
  const a = createChecks('example-0')
  a.fields.pop()
  assert.equal(createChecks('example-0').fields.length, 2)
  assert.equal(createChecks().fields.length, 0)
  assert.equal(run('', [], 204).passed, 1)
  assert.equal(run('', [], 404, '4xx').passed, 1)
  assert.equal(run('', [], 404, '400').passed, 0)
  assert.equal(run('', [], 400, '400').passed, 1)
  assert.equal(run('', [], 200, '').passed, 0)
})

test('JSON 指针识别数组、转义字符与空字段，跳过继承属性', () => {
  const body = '{"a/b":[{"~name":null,"":false}],"__proto__":"own"}'
  const { rows } = run(body, [
    equals('/a~1b/0/~0name', 'null'), equals('/a~1b/0/', 'false'), exists('/__proto__'),
    exists('/constructor'), exists('/a~1b/length'), exists('/a~1b/01'), exists('/bad~2'),
  ])
  assert.deepEqual(rows.map(r => r.pass), [true, true, true, true, false, false, false, false])
})

test('比较区分类型，过大整数不允许因精度损失误判相等', () => {
  const { rows } = run('{"id":9007199254740993,"value":"5","zero":0,"active":false}', [
    equals('/id', '9007199254740992'), equals('/value', '5'), equals('/value', '"5"'),
    equals('/zero', '0'), exists('/active'), equals('/zero', ''), equals('/zero', '{}'),
  ])
  assert.deepEqual(rows.map(r => r.pass), [true, false, false, true, true, true, false, false])
  assert.match(rows[1].message, /数字过大/)
})

test('空正文、普通文本和二进制不影响独立的 HTTP 校验', () => {
  for (const [body, binary] of [['', false], ['hello', false], ['{}', true]]) {
    const { rows } = run(body, [exists('/field')], 200, '200', binary)
    assert.equal(rows[0].pass, true)
    assert.equal(rows[1].pass, false)
    assert.match(rows[1].message, /响应/)
  }
})
