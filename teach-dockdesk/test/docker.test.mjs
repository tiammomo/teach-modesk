import test from 'node:test'
import assert from 'node:assert/strict'
import { dockerHandler, joinLogs } from '../server/tool.mjs'
import { groupProjects, parseLogs, imageMatches } from '../src/docker.mjs'
import { demo, simulate } from '../src/demo.mjs'

const id = 'a'.repeat(64)
const path = '/api/docker/control'
const request = { id, name:'orders', action:'stop', state:'running', confirm:true }
const fields = (...values) => values.map(v => JSON.stringify(v)).join('\t') + '\n'
const ps = fields(id, 'orders', 'running', 'Up 1 hour', 'orders:v1', '8080/tcp', 'demo', 'api')
const images = fields('sha256:' + id, 'orders', 'v1', '57 MB', '2 days ago')

test('queries only declared columns and preserves special characters in labels', async () => {
  const calls = []
  const handle = dockerHandler(async args => {
    calls.push(args)
    return args[0] === 'ps' ? ps.replace('"api"', '"api\\talpha"') : images
  })
  const result = await handle({path:'/api/docker/list',body:{}})
  assert.equal(result.control,false)
  assert.equal(result.containers[0].id,id)
  assert.equal(result.containers[0].service,'api\talpha')
  assert.equal(result.images[0].repository,'orders')
  assert.deepEqual(calls.map(a=>a[0]),['ps','image'])
  assert.ok(calls.every(a=>a.includes('--no-trunc')))
  assert.doesNotMatch(calls[0].at(-1),/\.Command|\.Labels|\.Mounts/)
  await assert.rejects(dockerHandler(async()=>'{bad\n')({path:'/api/docker/list',body:{}}),{status:502})
})

test('only accepts a full container ID and a bounded numeric tail', async () => {
  const calls = []
  const handle = dockerHandler(async args => { calls.push(args); return 'line 1' })
  const logs = body => handle({path:'/api/docker/logs',body})
  for (const invalid of ['--all',id.slice(0,12),id+'\n',id+';echo',null,[id]]) {
    await assert.rejects(logs({id:invalid,tail:50}),{status:400})
  }
  for (const tail of ['200',0,-1,10000]) await assert.rejects(logs({id,tail}),{status:400})
  assert.equal(calls.length,0)
  assert.deepEqual(await logs({id,tail:50}),{text:'line 1'})
  assert.deepEqual(calls,[['logs','--timestamps','--tail','50',id]])
})

test('control is opt-in. No arbitrary CLI command, invalid action or missing confirmation', async () => {
  const calls = []
  const run = async args => { calls.push(args); return ps }
  await assert.rejects(dockerHandler(run)({path,body:request}), {status:409})
  const handle = dockerHandler(run,true)
  for (const change of [{id:'a'}, {action:'rm'}, {action:'exec'}, {action:'constructor'},
      {action:['stop']}, {confirm:'true'}, {confirm:false}]) {
    await assert.rejects(handle({path,body:{...request,...change}}),{status:400})
  }
  assert.equal(await handle({path:'/api/docker/exec',body:request}),undefined)
  assert.deepEqual(calls,[])
})

test('mutation rechecks name, state, action and ID with Docker before execution', async () => {
  const calls = []
  const handle = dockerHandler(async args=>{ calls.push(args); return ps },true)
  for (const changed of [{state:'exited'}, {id:'d'.repeat(64)}, {name:'old-name'}, {action:'start'}]) {
    await assert.rejects(handle({path,body:{...request,...changed}}),{status:409})
  }
  assert.ok(calls.every(args=>args[0]==='ps'))
  assert.deepEqual(await handle({path,body:request}),{ok:true})
  assert.deepEqual(calls.at(-2).slice(-2),['--filter','id='+id])
  assert.deepEqual(calls.at(-1),['container','stop',id])
})

test('prevents overlapping operations on the same container and releases the lock on failure', async () => {
  let release
  const wait = new Promise(resolve => { release=resolve })
  let count = 0
  const handle = dockerHandler(async args=>{
    if(args[0]==='ps') return ps
    await wait
    if(!count++) throw Error('fixture')
  },true)
  const one = handle({path,body:request})
  await assert.rejects(handle({path,body:request}),{status:409})
  release()
  await assert.rejects(one,/fixture/)
  assert.deepEqual(await handle({path,body:request}),{ok:true})
})

test('offline Compose aggregates follow simulated changes; log parser treats HTML as text', () => {
  const {containers, images} = demo()
  assert.ok(containers.every(c=>images.some(i=>imageMatches(i,c))))
  assert.deepEqual(groupProjects(containers).map(g=>g.running),[4,2])
  const c = containers.find(c=>c.service==='worker')
  simulate(c,'start')
  assert.equal(groupProjects(containers)[0].running,5)
  assert.match(c.lines.at(-1),/pending=0/)
  simulate(c,'restart')
  simulate(c,'stop')
  assert.equal(c.state,'exited')
  const lines = parseLogs('2026-01-01T07:08:09.882Z \x1b[31mERROR <b>raw</b>\x1b[0m\nWARNING')
  assert.equal(lines[0].time,'07:08:09')
  assert.equal(lines[0].content,'ERROR <b>raw</b>')
  assert.equal(lines[1].severity,'warn')
})

test('UTC time interleaves complete stdout and stderr lines without corrupting text', () => {
  const a = '2026-01-01T07:00:01.000000001Z 已就绪'
  const b = '2026-01-01T07:00:02.000000001Z WARN 稍后重试'
  const c = '2026-01-01T07:00:03.000000001Z 完成'
  assert.equal(joinLogs([a,c].join('\n'),b+'\r\n'), [a,b,c].join('\n'))
  assert.equal(joinLogs(a,''),a)
})
