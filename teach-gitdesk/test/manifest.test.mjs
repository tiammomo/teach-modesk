import {test} from 'node:test'
import assert from 'node:assert/strict'
import {start} from '../server/core.mjs'
import {views} from '../src/views.js'

test('桌面入口的图标、媒体类型和快捷方式均可用，不签发网页会话',async t=>{
  const s=await start({tool:{},dist:new URL('../public/',import.meta.url)})
  t.after(()=>s.close())
  const res=await fetch(s.origin+'/app.webmanifest')
  assert.equal(res.headers.get('content-type'),'application/manifest+json')
  assert.equal(res.headers.get('set-cookie'),null)
  const manifest=await res.json()
  assert.equal(manifest.start_url,'/')
  assert.equal(manifest.display,'standalone')
  for(const link of manifest.shortcuts) assert.ok(views.some(v=>link.url==='/#view='+v.id))
  for (const icon of manifest.icons) {
    const response=await fetch(s.origin+icon.src)
    assert.equal(response.headers.get('content-type'),'image/png')
    const data=Buffer.from(await response.arrayBuffer())
    assert.equal(data.readUInt32BE(16)+'x'+data.readUInt32BE(20),icon.sizes)
  }
  assert.equal((await fetch(s.origin+'/not-public.png')).status,404)
})
