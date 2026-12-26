import test from 'node:test'
import assert from 'node:assert/strict'
import { readLogs, timestamp, dateTime, filterRows, byTime, toJSONL, histogram, MAX_FILE, TRACE, HIDDEN } from '../model.mjs'
import { sampleLogs } from '../demo.mjs'

test('统一 UTC、秒、毫秒和东八区日期，未知时间保持独立', () => {
  const utc = timestamp('2026-12-08T08:42:18Z')
  assert.equal(utc, timestamp('2026-12-08 16:42:18'))
  assert.equal(utc, timestamp('2026-12-08 16:42:18+0800'))
  assert.equal(utc, timestamp(utc))
  assert.equal(utc+1, timestamp((utc + 1)/1000))
  assert.equal(dateTime(utc+1), '2026-12-08 16:42:18.001')
  assert.equal(timestamp('2026-02-30T00:00:00Z'), null)
  assert.equal(timestamp('not a date'), null)
})

test('混合导入保留真实行号，兼容 JSON 字段别名与无时间的文本', () => {
  const {rows, malformed} = readLogs('\uFEFF2026-12-08 16:00:00,123 [WARN] [api] failed trace_id=TR-1\n\n' +
    '{"@timestamp":"2026-12-08T08:00:00.124Z","severity":"err","trace.id":"TR-1","logger":"queue","msg":"503"}\r\n{bad\nraw')
  assert.equal(malformed, 1)
  assert.equal(rows[0].service,'api')
  assert.equal(rows[0].level,'WARN')
  assert.equal(rows[0].traceId, 'TR-1')
  assert.equal(rows[1].id, 3)
  assert.equal(rows[1].level, 'ERROR')
  assert.equal(rows[1].message, '503')
  assert.equal(rows[2].level, 'OTHER')
  assert.deepEqual(byTime(rows).map(r => r.id), [3,1,4,5])
  assert.deepEqual(byTime(rows,false).map(r => r.id), [1,3,4,5])
  assert.equal(filterRows(rows, {service:'queue', query:'TR-1 503', level:'ERROR'}).length,1)
  assert.equal(filterRows(rows, {traceId:'TR-1'}).length,2)
  assert.equal(filterRows(rows, {traceId:'tr-1'}).length,0)
})

test('导出与搜索前遮蔽常见凭据字段和含有凭据的文本', () => {
  const { rows } = readLogs([JSON.stringify({
    level:'INFO', message:'ok', debug:'internal',
    headers:{Authorization:'mock-only', cookie:'mock-only'},
    items:[{password:'mock-only', apiKey:'mock-only'}],
  }), 'Authorization: Bearer mock-only', '{"message":"https://example.test/?token=mock-only"}',
  '{"message":"auth=mock-only"}'].join('\n'))
  assert.equal(rows[0].data.headers.Authorization,HIDDEN)
  assert.equal(filterRows(rows,{query:'mock-only'}).length,0)
  assert.ok(!JSON.stringify(rows).includes('mock-only'))
  const exported = toJSONL(rows)
  assert.ok(!exported.includes('internal'))
  assert.ok(!exported.includes('mock-only'))
  assert.equal(exported.split('\n').length,4)
  assert.equal(readLogs(exported).rows[1].message,HIDDEN)
})

test('限制单行、字节、行数，拒绝空文件与二进制', () => {
  assert.throws(()=>readLogs(' \n '),/没有/)
  assert.throws(()=>readLogs('x'.repeat(MAX_FILE+1)),/2 MiB/)
  assert.throws(()=>readLogs('x'.repeat(32769)),/第 1 行/)
  assert.throws(()=>readLogs('x\n'.repeat(10001)),/10,000/)
  assert.throws(()=>readLogs('x\0'),/二进制/)
  assert.throws(()=>readLogs('-----BEGIN EXAMPLE PRIVATE KEY-----'),/私钥/)
  assert.doesNotMatch(toJSONL(readLogs('{"debug":"internal-only"}').rows), /internal-only/)
})

test('按时间分桶时不丢失端点，选择区间与柱状图计数一致', () => {
  const full = sampleLogs()
  for (const rows of [full, full.slice(-1), full.slice(-6)]) {
    const bins = histogram(rows)
    assert.equal(bins.reduce((n,b) => n+b.count,0),rows.length)
    assert.ok(bins.length<=60)
    for (const bin of bins) assert.equal(filterRows(rows,{range:bin}).length, bin.count)
  }
  assert.deepEqual(histogram(readLogs('DEBUG testing').rows),[])
})

test('练习可由订单号、级别或链路 ID 定位到通知失败与重试成功', () => {
  const rows = sampleLogs()
  const chain = byTime(filterRows(rows,{query:'MO20261208108'}),false)
  assert.equal(chain.length,6)
  assert.equal(filterRows(rows,{level:'ERROR',query:TRACE})[0].data.status,503)
  assert.equal(chain[1].data.amount,599)
  assert.equal(chain.at(-1).data.status,200)
})
