import test from 'node:test'
import assert from 'node:assert/strict'
import { views } from '../src/views.js'
import { initialView, packSettings, readSettings } from '../../packages/dev/preferences.mjs'

const app = 'DockDesk'
const colors = ['#111111','#222222']
const ui = {mode:'dark',accent:colors[1],width:332,tight:true,font:14,home:'projects'}
test('启动页只接受已声明的页面，不识别路径、参数或命令',()=>{
  assert.equal(initialView('',ui.home,views).id,'projects')
  for (const hash of ['#demo','#view=projects&path=/tmp','#view=refresh','#view=__proto__','#view=https://example.invalid']) {
    assert.equal(initialView(hash,ui.home,views).id,'containers')
  }
  assert.equal(initialView('#view=projects','containers',views).id,'projects')
})
test('设置文件只传递外观和同款工具的入口，导入时校验类型和范围',()=>{
  const file = packSettings(app,{...ui,path:'private',text:'private'},colors,views)
  const text = JSON.stringify(file)
  assert.ok(!text.includes('private'))
  assert.deepEqual(readSettings(text,app,colors,views).ui,ui)
  const other = app==='GitDesk'?'DevDesk':'GitDesk'
  assert.equal(readSettings(text,other,colors,views).ui.home,undefined)
  for (const change of [{mode:'other'},{color:-1},{width:431},{font:'14'},{compact:'false'}]) {
    const input = {...file,theme:{...file.theme,...change}}
    assert.throws(()=>readSettings(JSON.stringify(input),app,colors,views))
  }
  assert.throws(()=>readSettings(JSON.stringify({...file,start:'refresh'}),app,colors,views))
})
