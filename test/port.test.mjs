import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { startFrame } from '../runtime/frame.mjs'

test('已有本机程序占用子工具端口时自动避让，原程序不受影响',async t=>{
  let count=0
  const occupied=createServer((req,res)=>{count++;res.end('busy')})
  occupied.listen(0,'127.0.0.1')
  await once(occupied,'listening')
  t.after(()=>occupied.close())
  const port=occupied.address().port
  const frame=await startFrame({port,app:'ApiDesk',tool:{},parent:'http://127.0.0.1:4310',
    dist:new URL('../teach-apidesk/dist/',import.meta.url)})
  t.after(()=>frame.close())
  assert.notEqual(Number(new URL(frame.origin).port),port)
  assert.match(await fetch(frame.origin).then(r=>r.text()),/name="desk-app" content="ApiDesk"/)
  assert.equal(count,0)
  assert.equal(await fetch('http://127.0.0.1:'+port).then(r=>r.text()),'busy')
})
