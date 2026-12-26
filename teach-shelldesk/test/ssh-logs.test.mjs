import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineLimit, logLines, logMatches, tailChange, tailLimit, tailSnapshot } from '../src/ssh-logs.js'
import { previewText } from '../src/ssh-files.js'
import { demoFiles } from '../src/ssh-demo-files.js'

function sample(value) {
  const bytes=Buffer.from(value)
  return tailSnapshot(bytes.subarray(-tailLimit),bytes.length)
}

test('跨 UTF-8 边界的片段位置按字节标示，未写完的字符留到下一次读取', () => {
  const growing=sample(Buffer.from('首行\n末行').subarray(0,-1))
  assert.equal(growing.text,'首行\n末')
  assert.equal(growing.end,10)
  assert.equal(growing.size,12)
  assert.equal(tailChange(growing,sample('首行\n末行')),'')
  assert.equal(sample('含\x00空字符'),null)
  assert.equal(sample('\x1b[32m'),null)
  assert.equal(sample(Buffer.from([0x80,0x81])),null)
  assert.equal(sample('x\u202eabc').text,'x�abc')
  assert.equal(tailSnapshot(Buffer.alloc(0),null),null)
  assert.equal(tailSnapshot(Buffer.alloc(5),-1),null)
  assert.equal(tailSnapshot(Buffer.alloc(5),123),null)
})

test('尾读比较能区分追加、截断、同大小改写及连续性未知', () => {
  const base = '开始'+'日志片段\n'.repeat(6000)
  const prior = sample(base)
  assert.equal(tailChange(prior,sample(base+'末尾')),'')
  assert.match(tailChange(prior,sample('新文件')),/截断/)
  assert.match(tailChange(sample('记录 1'),sample('记录 2')),/轮转/)
  assert.match(tailChange(sample('记录 1'),sample('替换内容较长')),/轮转/)
  assert.match(tailChange(prior,sample(base+'x'.repeat(tailLimit+16))),/没有重叠/)
  assert.equal(tailChange(sample(''),sample('首条')),'')
})

test('按级别与字面量联合筛选，包括重复、正则特殊字符与大小写，保留原文行号', () => {
  const log = logLines('INFO [a+] <b>\r\n2026 WARN [A+] [A+]\nERROR upstream\rGET /orders 404 3ms\n\n')
  assert.equal(log.counts.warn,2)
  assert.equal(log.total,5)
  const rows = logMatches(log.rows,'[a+]','warn')
  assert.equal(rows.length,1)
  assert.equal(rows[0].number,2)
  assert.equal(rows[0].parts.filter(part=>part.mark).length,2)
  assert.equal(rows[0].parts.map(p=>p.text).join(''),rows[0].text)
  assert.equal(logMatches(log.rows,'o [a','all')[0].parts.map(p=>p.text).join(''),'INFO [a+] <b>')
  const huge = logMatches(logLines('a'.repeat(tailLimit)).rows,'a','all')
  assert.ok(huge[0].parts.length<1300)
  assert.equal(huge[0].parts.map(p=>p.text).join(''),'a'.repeat(tailLimit))
})

test('大量短行最多显示 500 行，开头和末尾使用各自的片段行号', () => {
  const value = 'x\n'.repeat(1001)
  const start=logLines(value), tail=logLines(value,true)
  assert.equal(start.rows.length,lineLimit)
  assert.equal(start.rows.at(-1).number,lineLimit)
  assert.equal(tail.rows.length,lineLimit)
  assert.equal(tail.rows[0].number,502)
  assert.equal(tail.rows.at(-1).number,1001)
  assert.equal(logLines('').total,0)
})

test('演示跟随后追加日志且定期轮转，各读取者使用独立计数', () => {
  const get = tick => demoFiles({action:'tail',path:'/home/demo/logs/orders.log',tick})
  const initial=get(0)
  assert.equal(get(1).text.startsWith(initial.text),true)
  assert.match(tailChange(get(59),get(60)),/轮转/)
  assert.deepEqual(initial,get(0))
})

test('有 BOM 的完整 UTF-8 预览在首次查看末尾和后续追加时不误报内容改变', () => {
  const body=Buffer.from('\uFEFF日志开始\n')
  const prefix={text:previewText(body,false),start:0,end:body.length,size:body.length}
  assert.equal(tailChange(prefix,sample(body)),'')
  assert.equal(tailChange(prefix,sample(body.toString()+'追加\n')),'')
  assert.match(tailChange(prefix,sample('\uFEFF不同日志\n')),/轮转/)
})
