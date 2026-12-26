// Verify the full local installation, including an extracted portable package.
// Only the synthetic classroom, the launcher and our own child listeners are used.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'

const root = resolve(process.env.MODESK_ROOT || fileURLToPath(new URL('../', import.meta.url)))
const launcher = join(root, 'bin', process.platform === 'win32' ? 'MoDesk.exe' : 'MoDesk')
const {endpoints:defaults, validPort}=await import(pathToFileURL(join(root,'runtime/ports.mjs')))
const endpoints = {}
const simulate=process.env.MODESK_TEST_FALLBACK==='1'
const url = port => 'http://127.0.0.1:' + port + '/'
const request = (address, init) => fetch(address, {
  redirect:'error', signal:AbortSignal.timeout(15000), ...init,
})

// Bind and close rather than sending probes to a potentially unrelated process.
async function assertFree(port) {
  const server = createServer()
  await new Promise((resolve,reject) => {
    server.once('error', () => reject(Error('请先释放本机端口 ' + port)))
    server.listen(port, '127.0.0.1', () => server.close(resolve))
  })
}

async function classroomOnly() {
  const {startClassroom} = await import(pathToFileURL(join(root,'classroom.mjs')))
  const app = await startClassroom(0)
  try {
    const status = await request(app.origin+'/api/modesk/status')
    assert.deepEqual(await status.json(), {mode:'classroom', services:[]})
    const result = await request(app.origin+'/api/modesk/open', {
      method:'POST', headers:{'Content-Type':'application/json',Origin:app.origin},
      body:JSON.stringify({id:'api'}),
    })
    assert.equal(result.status,403)
  } finally {
    await app.close()
  }
}

// Merely opening a managed tool must never start a request or a connection.
function watchConnections(context, errors) {
  context.on('request', req => {
    if (req.method() === 'POST' && /^(\/api\/(send|connect|ssh))$/.test(new URL(req.url()).pathname))
      errors.push(req.url())
  })
  context.on('page', page => page.on('websocket', socket => errors.push(socket.url())))
}

async function openInBrowser(origin) {
  const browser = await chromium.launch({
    executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  })
  try {
    const context = await browser.newContext({locale:'zh-CN',serviceWorkers:'block'})
    const errors = []
    watchConnections(context, errors)
    const page = await context.newPage()
    context.on('weberror', error => errors.push(error.error().message))
    page.setDefaultTimeout(14000)
    const button = name => page.getByRole('button',{name,exact:true})
    await page.goto(origin)
    await expect(page.locator('body')).not.toContainText(/课堂|练习|课程|实训/)
    await button('打开本机 ApiDesk').click()
    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await assertFree(endpoints.api)
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      modal.getByRole('button',{name:'确认打开',exact:true}).click(),
    ])
    await popup.waitForURL(url(endpoints.api), {timeout:14000})
    await expect(popup.getByLabel('请求地址',{exact:true})).toHaveValue('')
    await expect(popup.locator('.api-response .api-badge')).toHaveCount(0)
    await expect(popup.getByTitle('环境管理', {exact:true})).toHaveText('开发环境')
    await expect(popup.locator('.api-tree')).toContainText('还没有保存的请求')
    await expect(popup.locator('.api-demo')).toHaveCount(0)
    await popup.getByRole('button', {name:'运行集合', exact:true}).click()
    const runner = popup.getByRole('dialog')
    await expect(runner.getByLabel('运行环境')).toHaveValue('development')
    await expect(runner.getByRole('button', {name:'打开的标签'})).toHaveAttribute('aria-pressed','true')
    await expect(runner.locator('input:checked')).toHaveCount(0)
    await expect(button('再次打开 ApiDesk')).toBeVisible()
    await popup.close()
    await button('开发连接').click()
    await button('停止 ApiDesk').click()
    await modal.getByRole('button',{name:'确认停止',exact:true}).click()
    await expect(modal).toHaveCount(0)
    await assertFree(endpoints.api)
    assert.deepEqual(errors,[])
  } finally {
    await browser.close()
  }
}

// Use a separate browser session so that the check for unwanted automatic
// connections on initial load stays independent of this explicit connection.
async function verifyDataRelease(browser, dir) {
  const path = join(dir, 'temporary.sqlite')
  const db = new DatabaseSync(path)
  try {
    db.exec("CREATE TABLE products(name TEXT); INSERT INTO products VALUES ('灯塔')")
  } finally {
    db.close()
  }
  const context = await browser.newContext({locale:'zh-CN', serviceWorkers:'block'})
  const page = await context.newPage()
  const base = url(endpoints.data)
  await page.goto(base)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('本机数据库文件').fill(path)
  const [response] = await Promise.all([
    page.waitForResponse(base+'api/connect'),
    dialog.getByRole('button',{name:'连接数据库'}).click(),
  ])
  assert.equal(response.status(),200)
  const {id} = await response.json()
  const token = await response.request().headerValue('x-desk-token')
  assert.ok(id && token)
  await expect(page.locator('.cm-content')).toContainText('products')
  await page.locator('.db-go').click()
  await expect(page.locator('.db-grid')).toContainText('灯塔')
  const probe = async () => {
    const res = await context.request.post(base+'api/query',{
      data:{id,sql:'SELECT 17'}, timeout:5000,
      headers:{Origin:new URL(base).origin,'X-Desk-Token':token},
    })
    const status = res.status()
    await res.dispose()
    return status
  }
  assert.equal(await probe(),200)
  await page.close()
  await expect.poll(probe).toBe(410)
  await context.close()
}

async function verifyManagedBench(browser, origin) {
  const context = await browser.newContext({locale:'zh-CN',serviceWorkers:'block',viewport:{width:1440,height:900}})
  const page = await context.newPage()
  const errors = []
  context.on('weberror',error=>errors.push(error.error().message))
  const opened = []
  context.on('request',req=>{
    if(req.method()!=='POST')return
    if(req.url()===origin+'/api/modesk/open')opened.push(req.postDataJSON().id)
    if(Object.values(endpoints).some(port=>req.url().startsWith(url(port))) && /api\/(send|ssh|connect)$/.test(req.url())) errors.push('unexpected connection')
  })
  await page.goto(origin+'/bench/?tools=api,data,shell,log&live=api')
  const frame = name=>page.frameLocator('iframe[title="'+name+'Desk 面板"]')
  const enable = async name=>{
    await page.getByRole('button',{name:'切换到本机 '+name+'Desk'}).click()
    await page.getByRole('button',{name:'确认打开',exact:true}).click()
    await expect(frame(name).locator('body')).toBeVisible()
  }
  await expect(frame('Api').frameLocator('iframe').locator('.api-response .api-badge').first()).toContainText('200')
  assert.deepEqual(opened,[])
  await enable('Api')
  await expect(frame('Api').getByLabel('请求地址',{exact:true})).toHaveValue('')
  await enable('Data')
  await expect(frame('Data').getByLabel('本机数据库文件')).toBeVisible()
  await page.getByRole('button',{name:'切换至 ShellDesk'}).click()
  await enable('Shell')
  await expect(frame('Shell').getByRole('dialog')).toBeVisible()
  assert.deepEqual(opened,['api','data','shell'])
  await page.getByRole('button',{name:'切回示例 ShellDesk'}).click()
  await page.getByRole('button',{name:'确认切回'}).click()
  await expect(frame('Shell').locator('.classhead')).toContainText('示例环境')
  assert.deepEqual(errors,[])
  await context.close()
}

async function verify(origin, dir) {
  const prefix = origin+'/api/modesk/'
  const status = await request(prefix+'status')
  assert.equal(status.status,200)
  const {mode,services,token} = await status.json()
  assert.equal(mode,'full')
  assert.deepEqual(services.map(item=>item.id),Object.keys(defaults))
  for(const {id,port,state} of services){
    assert.equal(state,'stopped',id)
    assert.ok(validPort(id,port),id)
    if(simulate)assert.notEqual(port,defaults[id])
    endpoints[id]=port
  }
  assert.match(token,/^[a-f0-9]{64}$/)
  const cookie = status.headers.get('set-cookie').split(';')[0]
  const open = (body, headers = {}) => request(prefix+'open',{
    method:'POST',
    headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie,'X-MoDesk-Token':token,...headers},
    body:JSON.stringify(body),
  })
  assert.equal((await open({id:'api'},{'X-MoDesk-Token':''})).status,403)
  assert.equal((await open({id:'api'},{Cookie:''})).status,403)
  assert.equal((await open({id:'api'},{Origin:'https://example.invalid'})).status,403)
  assert.equal((await open({id:'api',port:4321})).status,400)
  assert.equal((await open({id:'unknown'})).status,400)
  assert.equal((await open({id:'api'},{'Content-Type':'text/plain'})).status,415)
  await openInBrowser(origin)
  for (const [id,port] of Object.entries(endpoints)) {
    const start = await open({id})
    assert.equal(start.status,200,'无法启动 '+id)
    assert.deepEqual(await start.json(),{url:url(port)})
    const home = await request(url(port))
    assert.equal(home.status,200,id)
    const body = await home.text()
    if (id==='lan') {
      assert.match(body,/workspace\.js/)
      assert.match(await (await request(url(port)+'health')).text(),/^LanDesk\/.*-true$/)
    } else {
      assert.match(body,/name="desk-token" content="[a-f0-9]{64}"/)
      assert.match(body, /name="desk-managed" content="on"/)
      assert(body.includes('name="desk-app" content="' + id[0].toUpperCase()+id.slice(1)+'Desk"'))
    }
  }
  const current = await (await request(prefix+'status')).json()
  assert.deepEqual(current.services.map(v=>v.state),Array(7).fill('ready'))
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    const context = await browser.newContext({locale:'zh-CN', serviceWorkers:'block'})
    const errors = []
    watchConnections(context, errors)
    context.on('weberror', error => errors.push(error.error().message))
    for (const id of ['data','shell']) {
      const page = await context.newPage()
      await page.goto(url(endpoints[id]))
      await expect(page.getByRole('dialog').first()).toBeVisible()
      if (id === 'shell') {
        await expect(page.locator('body')).not.toContainText(/演示环境|打开本地演示/)
        await page.evaluate(() => localStorage.setItem('ssh.hosts', JSON.stringify([{
          id:'saved-1',name:'Saved server',group:'Local',host:'localhost',username:'test',port:22,auth:'key',
        }])))
        await page.reload()
        await expect(page.locator('.ssh-name')).toHaveText('Saved server')
        await expect(page.getByRole('dialog')).toHaveCount(0)
      }
      await page.close()
    }
    assert.deepEqual(errors,[])
    await verifyDataRelease(browser, dir)
    await verifyManagedBench(browser, origin)
  } finally {
    await browser.close()
  }
}

async function checkFull(dir) {
  const env = {...process.env, HOME:dir, USERPROFILE:dir, XDG_DATA_HOME:dir, LOCALAPPDATA:dir, DESK_CPU_ONLY:'1'}
  for(const name of Object.keys(env)) {
    if (/^MODESK_|^DESK_(?:LLM|OLLAMA|ASR)/i.test(name)) delete env[name]
  }
  execFileSync(launcher,['-doctor','-port','0'],{cwd:root,env,timeout:12000})
  const child=spawn(launcher,['-no-open','-port','0'],{cwd:root,env,stdio:['ignore','pipe','inherit']})
  const done=new Promise(resolve=>child.once('close',resolve))
  let timer
  const stop=()=>{if(child.exitCode===null && child.signalCode===null)child.kill('SIGTERM')}
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  try {
    const origin=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('MoDesk 启动超时')),25000)
      child.once('error',reject)
      child.once('exit',()=>reject(Error('MoDesk 在启动时退出')))
      createInterface({input:child.stdout}).on('line',line=>{
        const found=line.match(/^MoDesk\s+(http:\/\/127\.0\.0\.1:\d+)\/$/)
        if(found)resolve(found[1])
      })
    })
    clearTimeout(timer)
    await verify(origin, dir)
  }finally{
    clearTimeout(timer)
    stop()
    const fallback=setTimeout(()=>child.kill('SIGKILL'),8000)
    await done
    clearTimeout(fallback)
    process.off('SIGINT',stop)
    process.off('SIGTERM',stop)
  }
  // Windows termination interrupts the launcher before stdio EOF is processed.
  await expect.poll(async()=>{
    try {
      for(const port of Object.values(endpoints))await assertFree(port)
      return true
    }catch{return false}
  },{timeout:6000}).toBe(true)
}

await classroomOnly()
const reserved=[]
if(simulate){
  for(const port of Object.values(defaults)){
    const server=createServer(socket=>socket.destroy())
    await new Promise((resolve,reject)=>{
      server.once('error',error=>['EADDRINUSE','EACCES'].includes(error.code)?resolve():reject(error))
      server.listen(port,'127.0.0.1',()=>{reserved.push(server);resolve()})
    })
  }
}
const dir=await mkdtemp(join(tmpdir(),'modesk-check-'))
try {
  await checkFull(dir)
  console.log('✓ 离线隔离、会话验证、网页确认、七个独立服务、SQLite 关页回收与退出清理通过')
}finally{
  for(const server of reserved)server.close()
  await rm(dir,{recursive:true,force:true,maxRetries:3})
}
