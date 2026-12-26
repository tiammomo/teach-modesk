import test from 'node:test'
import assert from 'node:assert/strict'
import { dockerHandler } from '../server/tool.mjs'
import { demo, demoHeartbeat, simulate } from '../src/demo.mjs'
import { bytes, demoStat, traces, valuesFor } from '../src/metrics.mjs'
import { parseLogs } from '../src/docker.mjs'

const id = 'a'.repeat(64)
const fields = (...parts) => parts.map(f=>JSON.stringify(f)).join('\t')+'\n'
const stats = fields(id,'121.50%','4KiB / 500KiB','0.80%','50kB / 60kB','0B / 0B','15')
const path = '/api/docker/stats'

test('stats uses one exact ID, no stream, no shell and no custom format', async()=>{
  const calls = []
  const handle = dockerHandler(async args => { calls.push(args); return stats })
  for (const value of ['--all','abc',id+' --help',undefined,42]) {
    await assert.rejects(handle({path,body:{id:value}}),{status:400})
  }
  const sample = await handle({path,body:{id,format:'should-not-be-interpolated'}})
  assert.equal(calls.length,1)
  const [command,a,b,c,template,target] = calls[0]
  assert.deepEqual([command,a,b,c,target],['stats','--no-stream','--no-trunc','--format',id])
  assert.doesNotMatch(template,/should-not-be-interpolated/)
  assert.equal(sample.pids,'15')
  assert.deepEqual(valuesFor(sample),{cpu:121.5, memory:4096, received:50000, sent:60000, read:0, written:0})
  for (const res of [stats.replace(id,'b'.repeat(64)),'',stats+stats,stats.replace('121.50%','--')]) {
    await assert.rejects(dockerHandler(async()=>res)({path,body:{id}}),{status:409})
  }
})

test('network and volume inventory avoids host paths, arbitrary labels and write operations', async()=>{
  const calls = []
  const handle = dockerHandler(async args=>{
    calls.push(args)
    return args[0]==='network' ? fields(id,'orders','bridge','local','store') : fields('orders-data','local','local','store')
  })
  const read = type=>handle({path:'/api/docker/'+type,body:{command:'rm',format:'Mountpoint'}})
  assert.deepEqual((await read('networks')).items,[{id,name:'orders',driver:'bridge',scope:'local',project:'store'}])
  assert.deepEqual((await read('volumes')).items,[{name:'orders-data',driver:'local',scope:'local',project:'store'}])
  assert.deepEqual(calls.map(args=>args.slice(0,2)),[['network','ls'],['volume','ls']])
  for(const args of calls) assert.doesNotMatch(args.at(-1),/\.Labels|Mountpoint|Options/)
  assert.equal(await read('volume/rm'),undefined)
})

test('slow reads are bounded across tabs; cancellation and errors release slots', async()=>{
  let resume
  const blocked = new Promise(resolve=>{ resume=resolve })
  const handle = dockerHandler(async(_, signal)=>{
    if (!signal) await blocked
    else await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)))
    return stats
  })
  const body = {id}
  const controller = new AbortController()
  const waiting = handle({path,body, signal:controller.signal})
  const others = [1,2,3].map(()=>handle({path,body}))
  await assert.rejects(handle({path,body}),{status:429})
  controller.abort()
  await assert.rejects(waiting,{name:'AbortError'})
  await assert.rejects(handle({path,body,signal:controller.signal}),{name:'AbortError'})
  others.push(handle({path,body}))
  resume()
  assert.equal((await Promise.all(others)).length,4)
})

test('trend rendering converts binary and decimal units and does not draw gaps as zero',()=>{
  assert.equal(bytes('4 KiB'),4096)
  assert.equal(bytes('1.5GB'),1500000000)
  assert.equal(bytes('0 B'),0)
  for (const invalid of ['--','1X','100%','-1 MiB',undefined]) assert.equal(bytes(invalid),null)
  const sample = demoStat(id,1)
  const cpu = traces([sample,{...sample,cpu:'--'},sample],['cpu'])[0]
  assert.match(cpu,/M.*M/)
  assert.doesNotMatch(cpu,/NaN|Infinity|L/)
  assert.deepEqual(traces([{...sample,disk:'-- / --'}],['read','written']),[])
})

test('demo follow reflects the actual worker state, bounds stored events and levels',()=>{
  const {containers} = demo()
  const api = containers.find(c=>c.service==='api')
  const worker = containers.find(c=>c.service==='worker')
  demoHeartbeat(api,containers)
  assert.match(api.lines.at(-1),/offline/)
  simulate(worker,'start')
  for (let i=0;i<550;i++) demoHeartbeat(api,containers)
  assert.equal(api.lines.length,500)
  assert.match(api.lines.at(-1),/pending=0/)
  assert.deepEqual(parseLogs('info ok\ndebug details\nno level\nFATAL\nWARNING').map(l=>l.severity),
    ['info','debug','other','error','warn'])
})
