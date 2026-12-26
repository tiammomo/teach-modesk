import test from 'node:test'
import assert from 'node:assert/strict'
import { inspectDocument, generateType } from '../src/json-inspect.mjs'
import { resolvePath, pathOf } from '../src/json-path.mjs'
import { parseLink, renderLink } from '../src/url-model.mjs'
import { countText } from '../src/text-stats.mjs'

test('tree round trips pointer and path formats with unusual object keys, exact raw numbers',()=>{
  const text='{"a/b":{"~":{".":[-0,9387249568216345019,1.2345678912345e+20]}},"":"空","货品":{"x[1]":"abc"},"__proto__":true}'
  const rows=inspectDocument(text)
  for (const {id} of rows) {
    assert.equal(resolvePath(rows,pathOf(rows,id,'dot')),id)
    assert.equal(resolvePath(rows,pathOf(rows,id,'pointer')),id)
  }
  const index=resolvePath(rows,'/a~1b/~0/./1')
  assert.equal(pathOf(rows,index,'dot'),'$["a/b"]["~"]["."][1]')
  const {offset,length,value}=rows[index]
  assert.equal(value,'9387249568216345019')
  assert.equal(text.slice(offset,offset+length),value)
  assert.equal(rows[resolvePath(rows,'/')].value,'空')
  assert.equal(rows[resolvePath(rows,'/a~1b/~0/./0')].value,'-0')
  assert.throws(()=>resolvePath(rows,'/a~2b'), /Pointer/)
  assert.throws(()=>resolvePath(rows,'$.nope'),/节点/)
  assert.throws(()=>resolvePath(rows,'$.eval()'),/无效/)
})

test('inspections reject duplicated keys, excessive depth, count and size',()=>{
  for(const fn of [inspectDocument,generateType]) {
    assert.throws(()=>fn('{"x":1,"x":2}'),/重复/)
    assert.throws(()=>fn('['.repeat(82)+'1'+']'.repeat(82)),/嵌套/)
    assert.throws(()=>fn('['+'0,'.repeat(9999)+'0]'),/10000/)
    assert.throws(()=>fn('"'+ '字'.repeat(200000)+'"'),/512 KiB/)
  }
})

test('TypeScript object arrays merge optional fields and preserve null and nested unions',()=>{
  const input='[{"x":1,"nested":{"a":true},"items":[1,2]},{"x":null,"nested":{"b":"hi"},"items":["foo"],"first-name":"a"}]'
  const {code}=generateType(input,{name:'Demo'})
  assert.ok(code.startsWith('export type Demo = Array<{'))
  assert.match(code,/x: number \| null;/)
  assert.match(code,/a\?: boolean;/)
  assert.match(code,/b\?: string;/)
  assert.match(code,/items: Array<number \| string>;/)
  assert.match(code,/"first-name"\?: string;/)
  const {code:ro,unsafe}=generateType('{"id":123456789123456789,"x":[]}',{readonly:true,optional:true})
  assert.match(ro,/readonly id\?: number;/)
  assert.match(ro,/readonly x\?: ReadonlyArray<unknown>;/)
  assert.ok(unsafe)
  assert.match(generateType('null').code,/= null;/)
  assert.match(generateType('{}').code,/Record<string, unknown>/)
  for (const name of ['Array','new','X;bad','12Bad','']) assert.throws(()=>generateType('null',{name}),/名称/)
})

test('URL editor preserves repeated keys, encoded slash, +, fragment, empty flag and UTF-8',()=>{
  const raw='https://example.com:4321/store%2Farchive?tag=A&tag=B&city=%E6%9D%AD%E5%B7%9E&user=A%2BB+C&flag&empty=#%E6%8A%A5%E5%91%8A'
  const parts=parseLink(raw)
  assert.equal(renderLink(parts),raw)
  assert.equal(parts.hash,'报告')
  assert.equal(parts.pairs[2].value,'杭州')
  assert.equal(parts.pairs[3].value,'A+B C')
  parts.pairs[0].enabled=false
  parts.plus=false
  parts.pairs[1].value='=& #'
  parts.hash='a+b'
  assert.equal(renderLink(parts),'https://example.com:4321/store%2Farchive?tag=%3D%26%20%23&city=%E6%9D%AD%E5%B7%9E&user=A%2BB%20C&flag&empty=#a%2Bb')
  assert.equal(renderLink(parseLink('http://[::1]:8080/?flag&flag=')),'http://[::1]:8080/?flag&flag=')
})

test('URL validation prevents silent malformed encodings and authority confusion',()=>{
  for(const raw of ['mailto:hello','https://user:pass@example.com','https://example.com/?x=%EF','https://example.com/#%','https://example.com/?'+'x&'.repeat(201)]) {
    assert.throws(()=>parseLink(raw))
  }
  for(const invalid of [{host:'ignored@evil.com'},{host:'foo.invalid/another'},{path:'?query'},{port:'70000'},{scheme:'file'}]) {
    assert.throws(()=>renderLink({...parseLink('https://example.com/'),...invalid}))
  }
})

test('text counts normalize newlines, distinguish code points from graphemes, keep stable frequency order',()=>{
  const stats=countText("汉字 汉\r\nDon't don't STOP! 42\r\n\r\n👨‍👩‍👧‍👧")
  assert.equal(stats.metrics.chinese,3)
  assert.equal(stats.metrics.english,3)
  assert.equal(stats.metrics.digits,2)
  assert.equal(stats.metrics.lines,4)
  assert.equal(stats.metrics.blank,1)
  assert.deepEqual(stats.words,[["don't",2],['stop',1]])
  assert.deepEqual(stats.han,[['汉',2],['字',1]])
  const family=countText('👨‍👩‍👧‍👧').metrics
  assert.deepEqual([family.characters,family.codePoints,family.units,family.bytes],[1,7,11,25])
  assert.equal(countText('').metrics.lines,0)
  assert.equal(countText('a\na\n').metrics.unique,2)
  assert.equal(countText('a\r\nb').metrics.bytes,3)
  assert.throws(()=>countText('汉'.repeat(200000)),/512 KiB/)
})
