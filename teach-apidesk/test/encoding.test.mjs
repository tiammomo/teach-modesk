import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeBody } from '../server/response.mjs'
import { start } from '../server/core.mjs'
import * as tool from '../server/tool.mjs'

test('区分文本、二进制和无法解码的内容，保留下载所需原始字节', () => {
  const fixtures = [
    ['application/json', Buffer.from('{"hello":"世界"}'), '{"hello":"世界"}'],
    ['text/plain; charset = "windows-1252"', Buffer.from([0xe9]), 'é'],
    ['text/plain', Buffer.from([0xef,0xbb,0xbf,0x41]), 'A'],
    ['application/json; charset=utf-16le', Buffer.from('{"id":1}','utf16le'), '{"id":1}'],
    ['text/plain', Buffer.from([0xfe,0xff,0,0x42]), 'B'],
    ['application/cbor', Buffer.from([0xa1,0x61,0x78,1])],
    ['application/wasm', Buffer.from([1,2,3])],
    ['image/svg+xml', Buffer.from('<svg/>'), '<svg/>'],
    ['text/plain; charset=unknown', Buffer.from([0x41])],
    ['text/plain', Buffer.from([0xff,0xc1])],
  ]
  for (const [mime, data, expected] of fixtures) {
    const result = decodeBody(data, mime)
    assert.equal(result.binary, expected === undefined)
    if (!result.binary) assert.equal(result.body, expected)
    const restored = result.binary || result.rawBase64
      ? Buffer.from(result.rawBase64 ?? result.body, 'base64') : Buffer.from(result.body)
    assert.deepEqual(restored, data)
  }
})

test('示例服务读取 URL 编码表单时保留空字段、中文和重复值', async t => {
  const service = await start({ tool })
  t.after(service.close)
  const response = await tool.sendRequest({
    url: service.origin + '/demo/v1/orders', method:'POST',
    headers: [{ key:'Content-Type', value:'application/x-www-form-urlencoded; charset=UTF-8' }],
    body: new URLSearchParams([['city','广州'],['tag','a + b'],['tag','c'],['tag',''],['ref','']]).toString()
  }, undefined, service.origin)
  assert.equal(response.status,201)
  assert.deepEqual(JSON.parse(response.body).data,{ city:'广州', tag:['a + b','c',''], ref:'' })
})
