import {createServer,request} from 'node:http'
import {execFile} from 'node:child_process'
import {mkdir,mkdtemp,readdir,rm,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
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
test('未安装 Python 的工作台也能读取设备状态并显示安装指引',async()=>{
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

test('任务状态仅关联本页编号，排队任务可取消，取消后位置前移且不会执行',async t=>{
  if(!(await read()).ready)return t.skip('本机未安装计算依赖')
  const status=token=>fetch(origin+'/accelerator/status',{headers:{...headers,'x-desk-job':token}}).then(res=>res.json())
  const controllers=[]
  const run=(token,params)=>{
    const controller=new AbortController()
    controllers.push(controller)
    return submit(params,{headers:{...headers,'x-desk-job':token,origin,'content-type':'application/json'},signal:controller.signal})
      .catch(err=>err.name)
  }
  async function wait(token,state,position) {
    for(let n=0;n<60;n++){
      const out=await status(token)
      if(out.mine?.state===state && out.mine?.position===position)return out
      await delay(35)
    }
    assert.fail('任务位置未更新')
  }
  try{
    const first=run('demo-running',{seconds:5})
    await wait('demo-running','running')
    const second=run('demo-pending',{size:262144,steps:1})
    await wait('demo-pending','waiting',1)
    const third=run('demo-final',{size:262144,steps:1})
    const out=await wait('demo-final','waiting',2)
    assert.equal(out.waiting,2)
    assert.equal((await run('demo-pending',{})).status,409)
    assert.equal((await status('unrelated')).mine,null)
    assert.equal((await read()).mine,null)
    assert.doesNotMatch(JSON.stringify(out),/demo-pending|demo-final|demo-running/)
    controllers[1].abort()
    assert.equal(await second,'AbortError')
    const next=await wait('demo-final','waiting',1)
    assert.equal(next.history[0].state,'cancelled')
    assert.equal(next.history[0].ms,0)
    controllers[0].abort()
    assert.equal(await first,'AbortError')
    assert.equal((await third).status,200)
    assert.equal((await status('demo-final')).mine,null)
  }finally{controllers.forEach(c=>c.abort())}
})

test('上传时就限制重复任务和同时在途的正文，断开上传释放名额',async()=>{
  const uploads=[]
  const check=token=>submit({},{
    headers:{...headers,'x-desk-job':token,origin,'content-type':'application/json'},
    body:'{'
  }).then(r=>r.status)
  try {
    for (let i=0;i<4;i++) {
      const started=once(server,'request')
      const req=request(origin+'/accelerator/run',{
        method:'POST',headers:{...headers,origin,'content-type':'application/json','x-desk-job':'upload-'+i}
      })
      req.on('error',()=>{}) // The test closes the client before its request body is complete.
      req.write('{')
      const [incoming]=await started
      uploads.push({req,incoming})
    }
    assert.equal(await check('upload-0'),409)
    assert.equal(await check('extra'),429)
    const closed=new Promise(resolve=>uploads[0].incoming.once('close',resolve))
    uploads[0].req.destroy()
    await closed
    assert.equal(await check('upload-0'),400)
    assert.equal(await check('extra'),400)
  } finally {
    await Promise.all(uploads.map(({req,incoming})=>new Promise(resolve=>{
      if (incoming.destroyed) return resolve()
      incoming.once('close',resolve)
      req.destroy()
    })))
  }
})

test('工作台关闭时清理独立缓存，手动检查可重新探测环境',async t=>{
  const profile=await mkdtemp(join(tmpdir(),'desk-lab-test-'))
  const base=process.platform==='win32' ? join(profile,'Temp') : profile
  if(base!==profile) await mkdir(base)
  const key=process.platform==='win32'?'LOCALAPPDATA':'TMPDIR'
  const saved=process.env[key], savedPython=process.env.DESK_PYTHON
  compute.close()
  compute=createCompute()
  process.env[key]=profile
  try {
    assert.deepEqual(await readdir(base),[])
    const [info]=await Promise.all([read(),read(),read()])
    const dirs=await readdir(base)
    assert.equal(dirs.length,1)
    assert.match(dirs[0],/^modesk-python-/)
    const dir=join(base,dirs[0])
    if(process.platform!=='win32') assert.equal((await stat(dir)).mode & 0o077,0)
    if (!info.ready) return t.skip('本机尚未安装计算依赖')
    assert.equal((await submit({size:262144,steps:1})).status,200)
    assert.deepEqual(await readdir(base),dirs)
    process.env.DESK_PYTHON='missing-teach-desk-python'
    assert.equal((await read()).ready,true)
    const result=await fetch(origin+'/accelerator/status',{headers:{...headers,'x-desk-recheck':'1'}})
    assert.equal((await result.json()).ready,false)
    if (savedPython===undefined) delete process.env.DESK_PYTHON
    else process.env.DESK_PYTHON=savedPython
    compute.close()
    compute=createCompute()
    const started=once(server,'request')
    const checking=fetch(origin+'/accelerator/status',{headers})
    await started
    compute.close()
    assert.equal((await checking).status,503)
  } finally {
    if (saved===undefined) delete process.env[key]
    else process.env[key]=saved
    if (savedPython===undefined) delete process.env.DESK_PYTHON
    else process.env.DESK_PYTHON=savedPython
    compute.close()
    compute=createCompute()
    try {
      for(let i=0;i<100 && (await readdir(base)).length;i++) await delay(30)
      assert.deepEqual(await readdir(base),[])
    } finally { await rm(profile,{recursive:true,force:true}) }
  }
})

// Exercise real process handles and pipe closure without requiring Python or
// a GPU. A blocked probe is released explicitly by ending its stdin.
function processFixture(t,runProcess,gpu=false) {
  const saved=process.env.DESK_CPU_ONLY
  process.env.DESK_CPU_ONLY=gpu?'0':'1'
  compute.close()
  compute=createCompute({runProcess})
  t.after(()=>{
    compute.close()
    compute=createCompute()
    if(saved===undefined) delete process.env.DESK_CPU_ONLY
    else process.env.DESK_CPU_ONLY=saved
  })
}
const probeResult='console.log(JSON.stringify({numpy:"1",cuda:false}))'
const jobResult='console.log(JSON.stringify({result:{ok:true}}))'
const blocked='process.stdin.resume();process.stdin.once("end",()=>{'+probeResult+'})'
const fixtureProcess=(script,options,callback)=>execFile(process.execPath,['-e',script],options,callback)

test('共享环境检测期间断线立即释放编号和名额，其余请求继续执行',{timeout:15000},async t=>{
  const started=Promise.withResolvers()
  let probes=0,workers=0
  processFixture(t,(_,args,options,callback)=>{
    if (args.includes('--status')) {
      probes++
      const child=fixtureProcess(blocked,options,callback)
      started.resolve(child)
      return child
    }
    workers++
    return fixtureProcess(jobResult,options,callback)
  })
  const post=(id,options)=>submit({},{
    headers:{...headers,origin,'content-type':'application/json','x-desk-job':id},...options
  })
  const controller=new AbortController()
  const accepted=once(server,'request')
  const first=post('cold',{signal:controller.signal}).catch(e=>e.name)
  const [,res]=await accepted
  const probe=await started.promise
  const others=[]
  for(let i=0;i<3;i++){
    const accepted=once(server,'request')
    others.push(post('pending-'+i))
    await accepted
  }
  assert.equal((await post('extra',{body:'{'})).status,429)
  const disconnected=once(res,'close')
  controller.abort()
  assert.equal(await first,'AbortError')
  await disconnected
  // An invalid body must reach validation before the probe finishes.
  assert.equal((await post('cold',{body:'{'})).status,400)
  assert.equal(workers,0)
  probe.stdin.end()
  for (const job of others) assert.equal((await job).status,200)
  assert.equal(probes,1)
  assert.equal(workers,3)
})

test('进程同步启动失败和损坏的输出不会占住计算槽或重复记录任务',{timeout:10000},async t=>{
  let attempts=0
  processFixture(t,(_,args,options,callback)=>{
    if (args.includes('--status')) return fixtureProcess(probeResult,options,callback)
    if (++attempts===1) throw Object.assign(Error('fixture'),{code:'EMFILE'})
    return fixtureProcess(attempts===2?'console.log("invalid")':jobResult,options,callback)
  })
  assert.equal((await submit()).status,503)
  assert.equal((await read()).active,null)
  assert.equal((await submit()).status,500)
  assert.equal((await submit()).status,200)
  const status=await read()
  assert.equal(status.waiting,0)
  assert.equal(status.active,null)
  assert.deepEqual(status.history.map(item=>item.state),['done','error','error'])
})

test('关闭工作台同时回收挂起的设备查询和计算环境探测进程',{timeout:10000},async t=>{
  const both=Promise.withResolvers()
  const children=[]
  processFixture(t,(file,args,options,callback)=>{
    const child=fixtureProcess(blocked,options,callback)
    children.push({child,file,closed:once(child,'close')})
    if (children.length===2) both.resolve()
    return child
  },true)
  const response=fetch(origin+'/accelerator/status',{headers})
  await both.promise
  assert.ok(children.some(({file})=>file==='nvidia-smi'))
  compute.close()
  for(const {child,closed} of children) {
    assert.equal(child.killed,true)
    await closed
  }
  assert.equal((await response).status,503)
})
