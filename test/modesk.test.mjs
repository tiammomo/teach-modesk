import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {takeControl} from '../runtime/modesk.mjs'
import {startClassroom} from '../classroom.mjs'

test('启动凭证只交给回环控制器，错误启动参数也会从环境中移除',()=>{
  assert.equal(takeControl({}),null)
  for (const address of ['http://localhost:4321','http://127.0.0.1:65536','https://example.invalid','http://127.0.0.1:4321/path',undefined]) {
    const env={MODESK_CONTROL:address,MODESK_SECRET:'a'.repeat(64)}
    assert.throws(()=>takeControl(env))
    assert.deepEqual(env,{})
  }
})

test('控制器输出只保留白名单，跨站、过大或错误会话的操作不会到达控制器',async t=>{
  const secret='a'.repeat(64)
  const calls=[]
  const controller=createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req) body+=chunk
    calls.push([req.method,req.url,req.headers.authorization,body])
    res.end(JSON.stringify(req.url==='/status' ? {
      services:[{id:'api',port:34311,state:'ready',secret},{id:'git',port:9999,state:'ready'},
        {id:'data',port:4312,state:secret},{id:'other',port:9998,state:'ready'}],secret
    } : req.url==='/stop'?{stopped:true,secret}:{url:'https://example.invalid/',secret}))
  })
  controller.listen(0,'127.0.0.1')
  await once(controller,'listening')
  t.after(()=>{controller.close();controller.closeAllConnections()})
  const env={MODESK_CONTROL:'http://127.0.0.1:'+controller.address().port, MODESK_SECRET:secret}
  const control=takeControl(env)
  assert.deepEqual(env,{})
  const app=await startClassroom(0,control)
  t.after(app.close)
  const base=app.origin+'/api/modesk/'
  const status=await fetch(base+'status')
  const {mode,services,token}=await status.json()
  assert.equal(mode,'full')
  assert.equal(services.length,7)
  assert.deepEqual(services[0],{id:'api',port:34311,state:'ready'})
  assert.ok(services.slice(1).every(item=>item.state==='unavailable'))
  assert.equal(JSON.stringify(services).includes(secret),false)
  assert.equal(status.headers.get('cache-control'),'no-store')
  const cookie=status.headers.get('set-cookie')
  assert.match(cookie,/HttpOnly; SameSite=Strict;/)
  const headers={'Content-Type':'application/json',Origin:app.origin,Cookie:cookie.split(';')[0],'X-MoDesk-Token':token}
  const post=(action,body,extra)=>fetch(base+action,{method:'POST',headers:{...headers,...extra},body})
  const valid='{"id":"api"}'
  assert.equal((await post('open',valid,{'X-MoDesk-Token':'f'.repeat(64)})).status,403)
  assert.equal((await post('open',valid,{Origin:'https://example.invalid'})).status,403)
  assert.equal((await post('open',' '.repeat(513))).status,413)
  assert.equal((await post('open','{')).status,400)
  assert.equal((await post('open','{"id":"other"}')).status,400)
  assert.equal((await post('open','{"id":"api","args":[]}')).status,400)
  assert.equal((await post('restart',valid)).status,404)
  assert.equal(calls.length,1)
  const unexpected=await post('open',valid)
  assert.equal(unexpected.status,503)
  assert.doesNotMatch(await unexpected.text(),/example.invalid|aaaaaaa/)
  assert.deepEqual(await (await post('stop',valid)).json(),{stopped:true})
  assert.deepEqual(calls,[['GET','/status','Bearer '+secret,''],['POST','/open','Bearer '+secret,valid],
    ['POST','/stop','Bearer '+secret,valid]])
})

test('统一维护一个锁文件，迁移来源、工作区与版本保持同步',async()=>{
  const json=async file=>JSON.parse(await readFile(new URL('../'+file,import.meta.url),'utf8'))
  const root=await json('package.json')
  const {workspaces,version}=root
  const lock=await json('package-lock.json')
  const sources=await json('sources.json')
  assert.deepEqual(Object.keys(sources).sort(),[...workspaces].sort())
  assert.equal(workspaces.length,7)
  assert.equal(lock.version,version)
  assert.deepEqual(lock.packages[''].workspaces,workspaces)
  for(const name of ['',...workspaces]){
    const manifest=name ? await json(name+'/package.json') : root
    const entry=lock.packages[name]
    assert.equal(manifest.version,version)
    assert.equal(entry.version,version)
    for(const key of ['dependencies','devDependencies','optionalDependencies','peerDependencies']){
      assert.deepEqual(entry[key],manifest[key],(name||'.')+' '+key+' 与根锁文件不一致')
    }
    if(!name)continue
    assert.match(sources[name],/^[a-f0-9]{40}$/)
    await assert.rejects(json(name+'/package-lock.json'),{code:'ENOENT'})
  }
})

test('本机地址按工具隔离，只接受固定备用端口',async()=>{
  const {endpoints,validPort}=await import('../runtime/ports.mjs')
  for(const [id,port] of Object.entries(endpoints)){
    for(const offset of [0,30000,40000,50000])assert.ok(validPort(id,port+offset))
    for(const bad of [null,String(port),port+1,port+10000,port-1,65536])assert.equal(validPort(id,bad),false)
    assert.equal(validPort('__proto__',port),false)
  }
})

test('真实查询按会话隔离、拒绝跨来源并只记操作元数据',async t=>{
  const calls=[]
  const app=await startClassroom(0,async(action,kind,signal,payload)=>{
    if(action==='status')return {services:[]}
    calls.push({action,kind,payload})
    return {status:200,data:{items:['temporary-only']}}
  })
  t.after(app.close)
  const base=app.origin+'/api/modesk/'
  const client=async()=>{
    const status=await fetch(base+'status')
    const {token}=await status.json()
    const headers={'Content-Type':'application/json',Origin:app.origin,Cookie:status.headers.get('set-cookie').split(';')[0],'X-MoDesk-Token':token}
    return (kind,body,extra)=>fetch(base+'query/'+kind,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)})
  }
  const a=await client(),b=await client()
  const payload={host:'private.invalid',password:'not-in-log'}
  assert.equal((await a('cache',payload,{Origin:'https://example.invalid'})).status,403)
  assert.equal((await a('cache',payload,{'X-MoDesk-Token':''})).status,403)
  assert.equal((await a('other',payload)).status,404)
  assert.equal((await a('queue',{data:'x'.repeat(32768)})).status,413)
  assert.equal((await a('cache',payload)).status,200)
  assert.deepEqual(calls,[{action:'query',kind:'cache',payload}])
  const events=await (await a('events',{})).json()
  assert.equal(events.items[0].id,'cache')
  assert.doesNotMatch(JSON.stringify(events),/private|password|not-in-log|temporary-only/)
  assert.deepEqual(await (await b('events',{})).json(),{items:[]})
})
