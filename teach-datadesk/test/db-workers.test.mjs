import { test, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { handle, dispose } from '../server/tool.mjs'

// Observe real workers in this test file's process. No PID or pool controls
// should be part of the classroom HTTP API.
const fork = childProcess.fork
const workers = []
childProcess.fork = (...args) => {
  const worker = fork(...args)
  workers.push(worker)
  return worker
}
syncBuiltinESMExports()
after(() => {
  childProcess.fork = fork
  syncBuiltinESMExports()
})
afterEach(() => {
  dispose()
  workers.length = 0
})

const request = (path, body, session='a', signal) => handle({path:'/api/'+path,body,session,signal})
const connect = session => request('connect',{engine:'demo'},session)
const query = (id, sql='SELECT 1', session, signal) => request('query',{id,sql},session,signal)
const slow = 'SELECT count(*) FROM orders a JOIN orders b JOIN orders c JOIN orders d JOIN orders e'

test('短查询、元数据与计划复用同一个只读示例库，不跨会话或连接', async () => {
  const {id,schema} = await connect()
  for (let n=0; n<20; n++) assert.deepEqual((await query(id,'SELECT '+n)).rows,[[n]])
  assert.deepEqual((await request('schema',{id})).schema,schema)
  assert.ok((await request('plan',{id,sql:'SELECT * FROM orders'})).rows.length)
  await assert.rejects(query(id,'DELETE FROM orders'),{status:400})
  assert.deepEqual((await query(id,'SELECT COUNT(*) FROM orders')).rows,[[108]])
  await assert.rejects(query(id,'SELECT 1','b'),{status:410})
  assert.equal(workers.length,1)
  assert.equal(workers[0].listenerCount('message'),0)
  const other = await connect('b')
  await connect()
  assert.equal(workers.length,3)
  await request('disconnect',{id})
  assert.ok(workers[0].killed)
  assert.deepEqual((await query(other.id,'SELECT 2','b')).rows,[[2]])
  assert.equal(workers.length,3)
})

test('真实 SQLite 文件仍按任务独立打开，不能复用课堂示例进程', async t => {
  const folder = mkdtempSync(join(tmpdir(),'datadesk-demo-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const path = join(folder,'sample.db')
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE sample (id); INSERT INTO sample VALUES (9)')
  db.close()
  const demo = await connect()
  const file = await request('connect',{engine:'sqlite',path})
  assert.deepEqual((await query(file.id,'SELECT id FROM sample')).rows,[[9]])
  assert.deepEqual((await query(demo.id,'SELECT count(*) FROM orders')).rows,[[108]])
  assert.deepEqual(workers.map(w=>w.killed),[false,true,true])
})

test('空闲池有上限，回收冷连接后可以透明重建，不串用进程', async () => {
  const {id} = await connect()
  for (let n=0;n<4;n++) await connect()
  assert.equal(workers.length,5)
  assert.deepEqual(workers.map(w=>w.killed),[true,false,false,false,false])
  assert.deepEqual((await query(id)).rows,[[1]])
  assert.equal(workers.length,6)
  assert.equal(workers.filter(w=>!w.killed).length,4)
  dispose()
  assert.ok(workers.every(w=>w.killed))
})

test('并发上限为四个任务，断开会中止该连接的全部并行任务',async () => {
  const {id} = await connect()
  const tasks = Array.from({length:4},()=>assert.rejects(query(id,slow),{status:499}))
  await assert.rejects(query(id),{status:429})
  assert.equal(workers.length,4)
  await request('disconnect',{id})
  await Promise.all(tasks)
  assert.ok(workers.every(w=>w.killed))
  await assert.rejects(query(id),{status:410})
})

test('已取消、异常退出和超时的进程均不会接收后续请求',async t => {
  const {id} = await connect()
  const controller = new AbortController()
  const pending = query(id,slow,'a',controller.signal)
  controller.abort()
  await assert.rejects(pending,{status:499})
  assert.ok(workers[0].killed)
  const second = query(id,slow)
  workers[1].kill('SIGKILL')
  await assert.rejects(second,{status:502})
  t.mock.timers.enable({apis:['setTimeout']})
  const timed = query(id,slow)
  t.mock.timers.tick(12000)
  await assert.rejects(timed,{status:504})
  assert.ok(workers[2].killed)
  t.mock.timers.reset()
  assert.deepEqual((await query(id)).rows,[[1]])
  assert.equal(workers.length,4)
  workers[3].ref() // This assertion waits for an intentionally unref'ed child.
  const exited=once(workers[3],'exit')
  workers[3].kill('SIGKILL')
  await exited
  assert.deepEqual((await query(id)).rows,[[1]])
  assert.equal(workers.length,5)
})

test('空闲 30 秒释放进程，连接空闲 15 分钟后失效',async t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()})
  const {id} = await connect()
  t.mock.timers.tick(29000)
  assert.ok(!workers[0].killed)
  await query(id)
  t.mock.timers.tick(30000)
  assert.ok(workers[0].killed)
  assert.deepEqual((await query(id)).rows,[[1]])
  assert.equal(workers.length,2)
  t.mock.timers.tick(15*60*1000)
  await assert.rejects(query(id),{status:410})
  assert.ok(workers.every(w=>w.killed))
})

test('空闲工作进程和 IPC 不阻止课堂父进程自然退出',async () => {
  const url=new URL('../server/tool.mjs', import.meta.url)
  const script = 'import {handle} from '+JSON.stringify(url.href)+
    ';await handle({path:"/api/connect",body:{engine:"demo"},session:"local"});console.log("ready")'
  const {stdout}=await promisify(childProcess.execFile)(process.execPath,
    ['--input-type=module','-e',script],{timeout:5000})
  assert.equal(stdout.trim(),'ready')
})

test('取消待接收连接只匹配当前会话，不能用 ticket 查询或覆盖已有连接',async () => {
  const ticket = '01234567-abcd-4000-8000-123456789abc'
  const data = {engine:'demo',ticket}
  await assert.rejects(request('connect',{...data,ticket:'invalid'}),{status:400})
  const pending = assert.rejects(request('connect',data),{status:499})
  await assert.rejects(request('connect',data),{status:409})
  await assert.rejects(request('disconnect',{ticket},'b'),{status:410})
  await request('disconnect',{ticket})
  await pending
  assert.ok(workers[0].killed)
  const {id} = await request('connect',data)
  const second = await request('connect',data,'b')
  assert.notEqual(id,ticket)
  await assert.rejects(request('query',{ticket,sql:'SELECT 1'}),{status:400})
  await assert.rejects(request('disconnect',{id,ticket}),{status:400})
  await request('disconnect',{ticket})
  await assert.rejects(query(id),{status:410})
  assert.deepEqual((await query(second.id,'SELECT 2','b')).rows,[[2]])
  await assert.rejects(request('disconnect',{ticket}),{status:410})
})
