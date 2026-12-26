import {createServer} from 'node:http'
import {once} from 'node:events'
import {test,before,after} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {createCompute,parseMetrics} from '../runtime/compute.mjs'
let server,origin,compute
const headers={'x-desk-lab':'1'}
const read=()=>fetch(origin+'/accelerator/status',{headers}).then(r=>r.json())
const submit=(params={},options={})=>fetch(origin+'/accelerator/run',{
  method:'POST',headers:{...headers,origin,'content-type':'application/json'},
  body:JSON.stringify({id:'gpu',device:'cpu',params}),...options
})
before(async()=>{
  compute=createCompute()
  server=createServer((req,res)=>compute.handle(req,res,origin))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  origin='http://127.0.0.1:'+server.address().port
})
after(()=>{compute.close();server.closeAllConnections();server.close()})
test('部分硬件字段缺失时不显示假值',()=>{
  const s=parseMetrics('NVIDIA GeForce RTX 5070 Ti, 621.47, 16303, 4200, 12000, 0, [N/A], 300, N/A, 2550\n')
  assert.equal(s.power,null)
  assert.equal(s.temperature,null)
  assert.equal(s.util,0)
  assert.equal(s.total,16303)
  assert.equal(parseMetrics(''),null)
})
test('计算入口检查来源、工作台白名单、设备和请求大小',async()=>{
  assert.equal((await fetch(origin+'/accelerator/status')).status,403)
  assert.equal((await submit({},{headers:{...headers,origin:'http://example.invalid'}})).status,403)
  assert.equal((await submit({},{headers:{...headers,origin}})).status,415)
  for(const body of ['null','{','[]','{"id":"x","device":"cpu","params":{}}','{"id":"gpu","device":"cpu","params":[]}']){
    assert.equal((await submit({},{body})).status,400)
  }
  assert.equal((await submit({},{body:'x'.repeat(8*1024*1024+1)})).status,413)
})
test('未安装 Python 的课堂也能读取设备状态并显示安装指引',async()=>{
  const saved=process.env.DESK_PYTHON
  process.env.DESK_PYTHON='missing-teach-desk-python'
  try {
    const info=await read()
    assert.equal(info.ready,false)
    assert.equal(info.cuda,false)
    assert.ok(info.cpu.threads)
    assert.equal((await submit()).status,503)
  } finally {
    if (saved===undefined) delete process.env.DESK_PYTHON
    else process.env.DESK_PYTHON=saved
    compute.close()
    compute=createCompute()
  }
})
test('取消一个任务后释放计算槽并执行等待任务，历史不含输入',async t=>{
  if (!(await read()).ready) return t.skip('本机尚未安装计算依赖')
  const controller=new AbortController()
  const first=submit({seconds:5},{signal:controller.signal}).catch(e=>e.name)
  async function until(fn) {
    for(let i=0;i<30;i++){
      if(fn(await read()))return
      await delay(60)
    }
    assert.fail('计算队列未按预期更新')
  }
  await until(s=>s.active?.id==='gpu')
  const second=submit({size:262144,steps:1})
  await until(s=>s.waiting===1)
  controller.abort()
  assert.equal(await first,'AbortError')
  const out=await (await second).json()
  assert.ok(out.result?.maxError<1e-5)
  const status=await read()
  assert.equal(status.active,null)
  assert.equal(status.waiting,0)
  assert.deepEqual(status.history.map(r=>r.state),['done','cancelled'])
  assert.ok(!JSON.stringify(status.history).includes('params'))
  assert.equal((await submit({size:10})).status,400)
})
