import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dockerHandler } from '../server/tool.mjs'
import { diagnose, redactedReport } from '../src/diagnostic.mjs'
import { demo, demoDiagnostic, simulate } from '../src/demo.mjs'

const id = '1'.repeat(64)
const path = '/api/docker/diagnostic'
const status = ['status',id,'running',0,false,'healthy',0,2,'on-failure',3]
const rows = [
  status, ['port','443/tcp','9443','all'], ['port','8080/tcp','','internal'],
  ['network','orders-internal'], ['mount','volume','db-v1',true], ['mount','bind','',false]
]
const encode = lines=>lines.map(row=>JSON.stringify(row)).join('\n')
const fixture = lines=>dockerHandler(async()=>encode(lines))({path,body:{id}})

test('diagnostic endpoint pins a full container ID and requests individual safe fields',async()=>{
  const calls = []
  const handle = dockerHandler(async args=>{calls.push(args); return encode(rows)})
  for (const wrong of ['--help',id.slice(0,12),[id],null]) {
    await assert.rejects(handle({path,body:{id:wrong}}),{status:400})
  }
  assert.equal(calls.length,0)
  const result = await handle({path,body:{id,format:'{{json .}}',target:'ignored'}})
  const [args] = calls
  assert.deepEqual(args.slice(0,4),['inspect','--type','container','--format'])
  assert.equal(args[5],id)
  assert.equal(args.length,6)
  assert.doesNotMatch(args[4],/\.(Config|Env|Log|Output|Path|Cmd|Args|Source|Destination|Error|Labels|Entrypoint|IPAddress)\b|json \.(?:State|Mounts|HostConfig)?\}\}/)
  assert.match(args[4],/\.FailingStreak/)
  assert.equal(result.exit,null)
  assert.equal(result.ports[0].published,'9443')
  assert.equal(result.health,'healthy')
  assert.deepEqual(result.mounts[0],{type:'volume',name:'db-v1',writable:true})
  assert.ok(diagnose(result).some(n=>n.message.includes('所有接口')))
})

test('unexpected fields, invalid associations, malformed ports, wrong ID and stderr never become a snapshot',async()=>{
  for (const bad of [
    [], [status, status], [[...status.slice(0,1),'d'.repeat(64),...status.slice(2)]],
    [status,['port','123/tcp','99999','all']], [status,['port','123/tcp','1024','private']],
    [status,['mount','volume','test','bad']], [status,['other','private']],
    [['status',id,'running',0,false,'hidden',2,2,'no',0]]
  ]) {
    await assert.rejects(fixture(bad),err=>err.status===502 && !err.message.includes('private'))
  }
  const safe = await fixture([status,['network','/private/net'],['mount','bind','/private/bind',false],
    ['mount','volume','/private/home',true],['mount','secrettype','private',true]])
  assert.doesNotMatch(JSON.stringify(safe),/private|secrettype/)
})

test('rules distinguish signal 137 from confirmed OOM, detect health failures, and explain completed jobs', async()=>{
  const base = await fixture([status])
  const messages = fields => diagnose({...base,...fields}).map(a=>a.message).join(' ')
  assert.match(messages({exit:137,state:'exited'}),/可能来自强制终止/)
  assert.match(messages({exit:137,state:'exited',oom:true}),/引擎记录了内存不足/)
  assert.match(messages({exit:0,state:'exited'}),/正常退出/)
  assert.match(messages({health:'unhealthy'}),/健康检查未通过/)
  assert.match(messages({health:'none'}),/未配置健康检查/)
  assert.match(messages({mounts:[{type:'bind',writable:true}]}),/可写绑定/)
})

test('report uses a closed schema without ports, resource identifiers, arbitrary values or extra fields', async()=>{
  const d = await fixture(rows)
  const report = redactedReport({...d, ip:'10.2.3.4', Env:['private'],Name:'private', Error:'private', logs:'private'},false,0)
  const text = JSON.stringify(report)
  for (const raw of [id,'443/tcp','9443','orders-internal','db-v1','10.2.3.4','private']) assert.ok(!text.includes(raw))
  assert.equal(report.portBindings.all,1)
  assert.equal(report.mounts.writable,1)
  assert.equal(report.networkCount,1)
  assert.equal(report.source,'local')
  const poisoned = redactedReport({...d,state:'private',health:'private',exit:'private',policy:'private',restarts:'private'},true,0)
  assert.doesNotMatch(JSON.stringify(poisoned),/private/)
})

test('demo shows exhausted worker retries and clears the issue after recovery',()=>{
  const worker = demo().containers.find(c=>c.service==='worker')
  assert.ok(diagnose(demoDiagnostic(worker)).some(n=>n.message.includes('策略上限')))
  simulate(worker,'start')
  const snapshot = demoDiagnostic(worker)
  assert.equal(snapshot.exit,null)
  assert.equal(snapshot.restarts,0)
  assert.ok(!diagnose(snapshot).some(n=>n.message.includes('策略上限')))
})
