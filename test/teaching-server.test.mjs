import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startClassroom } from '../classroom.mjs'
import { courses } from '../classroom/catalog.mjs'
import { tools } from '../runtime/tools.mjs'
let app,frames
before(async()=>{
  app=await startClassroom(0)
  frames=await fetch(app.origin+'/classroom.json').then(r=>r.json())
})
after(async()=>app?.close())

async function session(id) {
  const origin=frames[id]
  const res=await fetch(origin)
  const cookie=res.headers.get('set-cookie').split(';')[0]
  assert.match(res.headers.get('content-security-policy'),new RegExp('frame-ancestors '+app.origin+';'))
  const html=await res.text()
  const proof=html.match(/name="desk-token" content="([0-9a-f]{64})"/)?.[1]
  assert.ok(proof)
  return (path,data={},headers={})=>fetch(origin+'/api/'+path,{method:'POST',body:JSON.stringify(data),
    headers:{cookie,origin,'x-desk-token':proof,'content-type':'application/json',...headers}})
}

test('每个课堂入口支持刷新，静态资源按白名单提供，源码路径不可访问',async()=>{
  for(const {id} of courses) {
    const page=await fetch(app.origin+'/'+id+'/?lesson=1')
    assert.equal(page.status,200)
    assert.match(await page.text(),/id="app"/)
  }
  const lan=await fetch(app.origin+'/lan-demo/index.html')
  assert.match(lan.headers.get('content-security-policy'),/connect-src 'none'/)
  for(const file of ['/classroom.mjs','/runtime/bridge.js','/package.json','/lan-demo/unlisted.svg','/assets/missing.js']) {
    assert.equal((await fetch(app.origin+file)).status,404)
  }
  assert.equal((await fetch(app.origin+'/classroom.json',{headers:{origin:'http://127.0.0.1:1'}})).status,403)
  assert.equal((await fetch(app.origin+'/',{method:'POST'})).status,405)
})

test('六个内嵌应用使用独立本机地址，校验页面会话与请求来源',async()=>{
  assert.deepEqual(Object.keys(frames),Object.keys(tools))
  assert.equal(new Set(Object.values(frames)).size,Object.keys(tools).length)
  for(const [id,title] of Object.entries(tools)) {
    assert.match(frames[id],/^http:\/\/127\.0\.0\.1:\d+$/)
    const post=await session(id)
    assert.deepEqual(await (await post('desk/status')).json(),{app:title})
    assert.equal((await post('desk/status',{},{'x-desk-token':''})).status,403)
    assert.equal((await post('desk/status',{},{origin:app.origin})).status,403)
    if (!['api','data'].includes(id)) assert.equal((await post('connect')).status,400)
  }
})

test('ApiDesk 只发送站内示例请求',async()=>{
  const post=await session('api')
  const demo=await post('send',{method:'GET',url:frames.api+'/demo/v1/orders'})
  const {status,body}=await demo.json()
  assert.equal(status,200)
  assert.match(body,/MO20261208108/)
  for(const url of [app.origin+'/demo/v1/orders',frames.api+'/classroom.js','',frames.data+'/demo/']) {
    const denied=await post('send',{method:'GET',url})
    assert.equal(denied.status,400)
  }
})

test('DataDesk 使用内存库，限制查询写入和跨会话读取',async()=>{
  const post=await session('data')
  for(const engine of ['sqlite','postgres','mysql']) assert.equal((await post('connect',{engine})).status,400)
  const {id}=await (await post('connect',{engine:'demo'})).json()
  assert.ok(id)
  const sql='SELECT 429 + 170 AS amount'
  const result=await (await post('query',{id,sql})).json()
  assert.equal(Number(result.rows[0][0]),599)
  assert.equal((await post('query',{id,sql:'DELETE FROM orders'})).status,400)
  const other=await session('data')
  assert.equal((await other('query',{id,sql})).status,410)
  assert.equal((await post('disconnect',{id})).status,200)
  assert.equal((await post('query',{id,sql})).status,410)
})

test('允许同源联查面板，主工作台和单独课堂页仍禁止嵌入',async()=>{
  for (const path of ['/bench/?tools=api,data','/','/api/','/courses/']) {
    const response=await fetch(app.origin+path)
    assert.equal(response.status,200)
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  }
  for(const {id} of courses){
    const response=await fetch(app.origin+'/panel/'+id+'/')
    assert.equal(response.status,200)
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'self'/)
  }
  for(const path of ['/panel/api','/panel/modesk/','/panel/bench/','/panel/api/extra','/panel/api/secret.js'])
    assert.equal((await fetch(app.origin+path)).status,404)
})

test('预压缩脚本与原文一致，只有构建指纹资源长期缓存', async () => {
  for (const origin of [app.origin, ...Object.values(frames)]) {
    const page = await fetch(origin)
    assert.equal(page.headers.get('cache-control'), 'no-store')
    const html = await page.text()
    const path = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
    assert.ok(path, origin)
    const request = (encoding, method = 'GET') => fetch(origin + path, {
      headers: { 'accept-encoding': encoding }, method,
    })
    const plain = await request('identity')
    assert.equal(plain.status, 200)
    assert.equal(plain.headers.get('content-encoding'), null)
    assert.equal(plain.headers.get('vary'), 'Accept-Encoding')
    assert.match(plain.headers.get('cache-control'), /private,.*immutable/)
    const compressed = await request('br;q=0.3, gzip;q=0.8')
    assert.equal(compressed.headers.get('content-encoding'), 'gzip')
    assert.equal(compressed.headers.get('content-type'), plain.headers.get('content-type'))
    assert.ok(+compressed.headers.get('content-length') < +plain.headers.get('content-length'))
    const expected = await plain.text()
    assert.equal(await compressed.text(), expected)
    const modern = await request('gzip, br')
    assert.equal(modern.headers.get('content-encoding'), 'br')
    assert.equal(await modern.text(), expected)
    assert.equal((await request('br;q=0, gzip', 'HEAD')).headers.get('content-encoding'), 'gzip')
    const head = await request('gzip', 'HEAD')
    assert.equal(head.headers.get('content-length'), compressed.headers.get('content-length'))
    assert.equal(await head.text(), '')
    for (const encoding of ['gzip;q=0.000', 'br;q=0, gzip;q=0', 'xgzip', 'br;q=invalid']) {
      assert.equal((await request(encoding, 'HEAD')).headers.get('content-encoding'), null)
    }
    for (const url of [path + '.gz', path + '.br', '/assets/missing-z1234567.js']) {
      const absent = await fetch(origin + url)
      assert.equal(absent.status, 404)
      assert.notEqual(absent.headers.get('cache-control')?.includes('immutable'), true)
    }
  }
  const listing = await fetch(app.origin + '/classroom.json')
  assert.equal(listing.headers.get('cache-control'), 'no-store')
})

test('关闭一个工作台不会清除同时运行的另一个工作台的数据库连接',async t=>{
  const sibling=await startClassroom(0)
  t.after(()=>sibling.close())
  const post=await session('data')
  const {id}=await (await post('connect',{engine:'demo'})).json()
  assert.ok(id)
  await sibling.close()
  const reply=await post('query',{id,sql:'SELECT 17'})
  assert.equal(reply.status,200)
  assert.deepEqual((await reply.json()).rows,[[17]])
  assert.equal((await post('disconnect',{id})).status,200)
})
