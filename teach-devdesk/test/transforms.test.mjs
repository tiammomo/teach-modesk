import test from 'node:test'
import assert from 'node:assert/strict'
import { transform } from '../src/transforms.mjs'
import { textExtra } from '../src/text-extras.mjs'
import { tools } from '../src/catalog.js'
const convert = (id,source,extra={}) => transform(id, {source,...extra}).text

test('every text tool has a working built-in example', () => {
  for (const {id,sample,modes,target} of tools) {
    if (sample===undefined && id!=='uuid') continue
    const run = ['xml','markdown','regex'].includes(id) ? textExtra : transform
    const {text} = run(id,{
      source:sample ?? '',target, mode:Object.keys(modes || {})[0],count:10,
      from:'toml',to:'json',pattern:'MO[0-9]+', flags:'gu',replacement:''
    })
    assert.ok(text.length,id)
  }
})

test('JSON retains numeric spelling, escaped keys and source order, with recursive sort opt-in', () => {
  const text = '{"z":["a",{"b":-0,"a":2.3e4}],"10":123456789123456789,"2":true,"a\\b":[]}'
  const formatted = convert('json',text,{indent:4})
  assert.ok(formatted.startsWith('{\n    "z": ['))
  assert.equal(convert('json',formatted,{mode:'min'}),text)
  assert.equal(convert('json','{"z":0,"a":{"b":1,"a":2}}',{mode:'sort',indent:'tab'}),'{\n\t"a": {\n\t\t"a": 2,\n\t\t"b": 1\n\t},\n\t"z": 0\n}')
  assert.throws(()=>convert('json','{"a":1,"\\u0061":2}'), /重复/)
  assert.throws(()=>convert('json','{"a":1,}'), /语法/)
})

test('configuration conversion rejects corrupt, ambiguous and lossy inputs',()=>{
  const cfg = (from,to,source)=>convert('config',source,{from,to})
  assert.equal(cfg('toml','json','[shop]\ncity="杭州"'),'{\n  "shop": {\n    "city": "杭州"\n  }\n}')
  assert.equal(cfg('json','toml','{"k":100}'),'k = 100')
  assert.equal(cfg('yaml','json','ready: true'),'{\n  "ready": true\n}')
  assert.equal(cfg('json','yaml','{"ready":true}'),'ready: true')
  assert.throws(()=>cfg('toml','yaml','\0'.repeat(3181)),/空字节/)
  assert.throws(()=>cfg('toml','json','a = 1\nb ='),/第 2 行/)
  assert.throws(()=>cfg('json','toml','{"x":null}'),/null/)
  assert.throws(()=>cfg('json','toml','[]'),/根节点/)
  assert.throws(()=>cfg('toml','json','x = 123456789123456789'),/安全整数/)
  assert.throws(()=>cfg('yaml','json','a: &x [1]\nb: *x'),/别名/)
})

test('CSV respects multiline quoted fields, identifiers and formula escaping',()=>{
  const from = text=>convert('csv',text,{mode:'json'})
  const to = text=>convert('csv',text,{mode:'csv'})
  const parsed = from('id,note\n001,"one,\ntwo"\n')
  assert.deepEqual(JSON.parse(parsed), [{id:'001',note:'one,\ntwo'}])
  assert.equal(to(parsed),'id,note\n001,"one,\ntwo"')
  assert.equal(to('[{"x":"=1+2"}]'), 'x\n"\'=1+2"')
  assert.equal(to('[{"v":-4},{"a":"ok"}]'),'v,a\n-4,\n,ok')
  assert.throws(()=>from('a,a\n1,2'),/表头/)
  assert.throws(()=>from('a,b\n1'),/列数/)
  assert.throws(()=>to('[{"a":{}}]'),/嵌套/)
})

test('UTF-8 codecs are reversible, invalid sequences give clear errors',()=>{
  for (const id of ['url','base64']) {
    const text='订单 📦 +/=?'
    const encoded=convert(id,text,{mode:'encode'})
    assert.equal(convert(id,encoded,{mode:'decode'}),text)
  }
  assert.equal(convert('url','a+b',{mode:'decode'}),'a+b')
  assert.throws(()=>convert('url','%8F',{mode:'decode'}),/URL/)
  assert.throws(()=>convert('base64','/w==',{mode:'decode'}),/UTF-8/)
  assert.throws(()=>convert('base64','*',{mode:'decode'}),/Base64/)
})

test('timestamps use explicit units and offsets, validate leap days and negative time',()=>{
  const timestamp=(v,mode)=>convert('time',v,{mode})
  assert.equal(timestamp('0','sec'),timestamp('1970-01-01 08:00:00+08:00','iso'))
  assert.match(timestamp('-1','ms'),/1969-12-31T23:59:59.999Z/)
  assert.throws(()=>timestamp('2026-02-29T00:00:00Z','iso'),/日期/)
  assert.throws(()=>timestamp('2024-03-11 23:00','iso'),/时区/)
  assert.throws(()=>timestamp('','sec'),/整数/)
})

test('UUID generation honors count and formatting',()=>{
  const rows = convert('uuid','',{count:100,compact:true,upper:true}).split('\n')
  assert.equal(new Set(rows).size,100)
  assert.ok(rows.every(s=>/^[0-9A-F]{12}4[0-9A-F]{3}[89AB][0-9A-F]{15}$/.test(s)))
  assert.throws(()=>convert('uuid','',{count:1001}),/1000/)
})

test('text diff, line cleanup and SQL dialects preserve data literals',()=>{
  const diff = transform('diff',{source:'a\nb\n',target:'a\nc\n'})
  assert.equal(diff.note,'新增 1 行 · 删除 1 行')
  assert.equal(diff.text,'  a\n- b\n+ c')
  assert.equal(transform('diff',{source:' a ',target:'a',trim:true}).note,'内容相同')
  assert.equal(convert('lines',' a\n\n b ',{mode:'trim'}),'a\nb')
  assert.equal(convert('lines','b\na\nb',{mode:'unique'}),'b\na')
  assert.equal(convert('lines','b\na',{mode:'sort'}),'a\nb')
  for (const mode of ['mysql','postgresql','sql','sqlite']) {
    assert.match(convert('sql',"select 'foo' from t",{mode,upper:true}),/^SELECT\s+'foo'\s+FROM/)
  }
})

test('large and deeply nested payloads are bounded',()=>{
  assert.throws(()=>convert('json','字'.repeat(200000)), /512 KiB/)
  assert.throws(()=>convert('json','['.repeat(100)+'0'+']'.repeat(100)), /嵌套/)
  assert.throws(()=>convert('lines','a'.repeat(524289),{mode:'unique'}), /512 KiB/)
  assert.throws(()=>convert('diff','one\n'.repeat(8000),{target:'a'}),/8000/)
  assert.throws(()=>convert('csv','a'.repeat(3000)+'\n'+'b\n'.repeat(1000),{mode:'json'}), /过大/)
})

test('JSONL 逐行保留长整数、字面量和数组，BOM、CRLF 和文件末尾换行可处理',()=>{
  const rows=['{"n":123456789012345678901,"x":"a\\nb","s":"\\u4e2d"}','[true,false,null,-0,1.230e+5]','"文本"','null','42']
  const {text,note}=transform('jsonl',{source:'\uFEFF'+rows.join('\r\n')+'\r\n',mode:'json',skipEmpty:false})
  assert.equal(text,'[\n  '+rows.join(',\n  ')+'\n]')
  assert.match(note,/5 条记录/)
  assert.equal(convert('jsonl',text,{mode:'jsonl'}),rows.join('\n')+'\n')
  assert.equal(convert('jsonl','[\n  { "a": [1, 2] },\n false\n]',{mode:'jsonl'}),'{"a":[1,2]}\nfalse\n')
  assert.equal(convert('jsonl','[]',{mode:'jsonl'}),'')
})

test('JSONL 错误保留物理行号，不回显输入片段或产生部分结果',()=>{
  const source='true\n\t\n{"x":1}\n'
  assert.match(transform('jsonl',{source,mode:'json'}).note,/忽略 1 个空行/)
  assert.throws(()=>convert('jsonl',source,{mode:'json',skipEmpty:false}),/第 2 行为空/)
  assert.throws(()=>convert('jsonl','\n\n',{mode:'json'}),/至少一行/)
  assert.throws(()=>convert('jsonl','null\n\nraw-value-should-never-leak',{mode:'json'}),error=>{
    assert.match(error.message,/第 3 行.*语法错误/)
    assert.doesNotMatch(error.message,/raw-value/)
    return true
  })
  assert.throws(()=>convert('jsonl','false\n{"a":1,"\\u0061":2}',{mode:'json'}),/第 2 行.*重复/)
  assert.throws(()=>convert('jsonl','{"x":1}',{mode:'jsonl'}),/数组/)
  assert.throws(()=>convert('jsonl','true\u0000',{mode:'json'}),/空字节/)
})

test('JSONL 限制单次 UTF-8 输入与记录数量',()=>{
  assert.throws(()=>convert('jsonl','"'+ '汉'.repeat(175000)+'"',{mode:'json'}),/512 KiB/)
  assert.throws(()=>convert('jsonl','1\n'.repeat(10001),{mode:'json'}),/10000/)
  assert.throws(()=>convert('jsonl','['+'1,'.repeat(10000)+'2]',{mode:'jsonl'}),/10000/)
})
