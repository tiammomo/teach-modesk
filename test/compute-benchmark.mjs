// Optional CPU comparison against a built package or another checkout. Do not
// make wall-clock values a CI threshold; the same machine can have very different loads.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {performance} from 'node:perf_hooks'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

process.env.DESK_CPU_ONLY='1'
const root=resolve(process.argv[2] || '.')
const {createCompute}=await import(pathToFileURL(resolve(root,'runtime/compute.mjs')))
const compute=createCompute()
const server=createServer((req,res)=>compute.handle(req,res,origin))
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const headers={origin,'x-desk-lab':'1','content-type':'application/json'}
const params={size:262144,steps:1}
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)]
async function read() {
  const start=performance.now()
  const response=await fetch(origin+'/accelerator/status',{headers})
  const info=await response.json()
  assert.ok(info.ready,'请先安装计算依赖或设置 DESK_PYTHON。')
  return {python:info.python,numpy:info.numpy,ms:Math.round(performance.now()-start)}
}
async function run(token) {
  const start=performance.now()
  const response=await fetch(origin+'/accelerator/run',{
    method:'POST',headers:{...headers,'x-desk-job':token},
    body:JSON.stringify({id:'gpu',device:'cpu',params})
  })
  const data=await response.json()
  assert.ok(response.ok && data.result?.maxError<1e-5,data.error || 'CPU 校验失败。')
  return {wait:data.waitMs,ms:Math.round(performance.now()-start)}
}
try {
  const initial=await read()
  const single=[],batch=[],lastWait=[],poll=[]
  for(let i=0;i<11;i++) single.push((await run('single-'+i)).ms)
  for(let i=0;i<5;i++) {
    const start=performance.now()
    const jobs=await Promise.all([0,1,2,3].map(n=>run('batch-'+n)))
    batch.push(Math.round(performance.now()-start))
    lastWait.push(Math.max(...jobs.map(job=>job.wait)))
  }
  for(let i=0;i<5;i++) {
    if (i) await delay(3000)
    poll.push((await read()).ms)
  }
  console.log(JSON.stringify({initial,params,singleMs:median(single),batchMs:median(batch),
    lastWaitMs:median(lastWait),pollMs:poll,samples:{single,batch,lastWait}},null,2))
} finally {
  compute.close()
  server.closeAllConnections()
  server.close()
}
