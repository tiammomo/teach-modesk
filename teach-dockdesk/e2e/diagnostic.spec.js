import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const btn = (page,name) => page.getByRole('button',{name,exact:true})
const pick = (page,name) => page.locator('.container-list button').filter({hasText:name}).click()
const diagnostic = page => page.getByRole('region',{name:'容器诊断'})
const containers=['alpha','beta'].map((name,i)=>({
  id:(i?'b':'a').repeat(64),name,state:'running',image:'test',ports:'',service:'',project:'',status:'Up'
}))
const fixture = {containers,images:[],control:false,host:'unix:///var/run/docker.sock'}
const snapshot = id=>({
  id,state:'running',exit:null,oom:false,health:'unhealthy',failures:4,restarts:3,policy:'on-failure',retries:6,
  ports:[{target:'80/tcp',scope:'loopback',published:'9088'}],mounts:[{name:'secret-volume',type:'volume',writable:true}],
  networks:['secret-network']
})

test('诊断演示从通知失败到恢复，报告保留结构化状态并去除名称、ID 和端口',async({page})=>{
  const calls=[]
  page.on('request',req=>{if (req.url().includes('/api/docker/')) calls.push(req.url())})
  await page.goto('/#view=containers')
  await pick(page,'notify-worker')
  await btn(page,'诊断').press('Enter')
  await expect(diagnostic(page)).toContainText('失败重启计数已达策略上限')
  const download = page.waitForEvent('download')
  await btn(page,'导出脱敏报告').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('dockdesk-diagnostic.json')
  const text = await readFile(await file.path(),'utf8')
  const report = JSON.parse(text)
  expect(report.exit).toBe(1)
  expect(report.restart.count).toBe(3)
  expect(report.source).toBe('demo')
  expect(text).not.toMatch(/notify-worker|9f03be8c6772|moyuan-store/)
  await btn(page,'启动').click()
  await btn(page,'确认启动').click()
  await expect(diagnostic(page)).not.toContainText('策略上限')
  await expect(diagnostic(page)).toContainText('未配置健康检查')
  await pick(page,'metrics')
  await expect(diagnostic(page)).toContainText('健康检查未通过')
  expect(calls).toHaveLength(0)
})

test('320px 视图可通过键盘跳转网络和挂载卷并回到原容器',async({page})=>{
  await page.setViewportSize({width:320,height:720})
  await page.goto('/#view=containers')
  await pick(page,'orders-db')
  await btn(page,'诊断').click()
  await expect(diagnostic(page)).toContainText('5432/tcp')
  await expect(diagnostic(page)).toContainText('本机回环')
  await expect(page.locator('.inspect-tabs')).toBeVisible()
  const valid = await page.evaluate(()=>['.dock','.inspect-tabs','.diagnostic'].every(s=>{
    const rect = document.querySelector(s)
    return rect.scrollWidth<=rect.clientWidth+1
  }))
  expect(valid).toBe(true)
  for (const name of ['moyuan-store_orders-data','moyuan-store_default']) {
    await btn(diagnostic(page),name).press('Enter')
    await expect(page.locator('.resource-detail')).toContainText(name)
    await expect(page.locator('button.resource-row')).toHaveCount(1)
    await expect(btn(page,'返回容器诊断')).toBeFocused()
    await btn(page,'返回容器诊断').press('Enter')
    await expect(page.locator('.inspector')).toContainText('orders-db')
    await expect(diagnostic(page)).toBeFocused()
  }
})

test('本机诊断按需加载，取消、切换、错误恢复均不得把迟到结果或错误对象写入报告',async({page})=>{
  const blocked = []
  const calls = []
  let fail = true
  await page.route('**/api/docker/**',async route=>{
    const path = new URL(route.request().url()).pathname
    if(path.endsWith('/list')) return route.fulfill({json:fixture})
    if(path.endsWith('/networks')) return route.fulfill({json:{items:[{name:'secret-network-old',driver:'bridge',scope:'local',project:''}]}})
    expect(path).toBe('/api/docker/diagnostic')
    const {id} = route.request().postDataJSON()
    calls.push(id)
    if(id.startsWith('a')) await new Promise(resolve=>blocked.push(resolve))
    else if(fail) return route.fulfill({status:502,json:{error:'容器已变化'}})
    const d = snapshot(id)
    if(id.startsWith('a')) d.health = 'starting'
    await route.fulfill({json:d})
  })
  await page.goto('/#view=containers')
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await expect(page.locator('.inspector')).toContainText('alpha')
  expect(calls).toHaveLength(0)
  await btn(page,'诊断').click()
  await expect.poll(()=>blocked.length).toBe(1)
  await btn(page,'取消读取').click()
  await expect(diagnostic(page)).toContainText('已取消读取')
  blocked.shift()()
  await btn(page,'重新诊断').click()
  await expect.poll(()=>blocked.length).toBe(1)
  await pick(page,'beta')
  await btn(page,'诊断').click()
  await expect(diagnostic(page)).toContainText('容器已变化')
  await expect(btn(page,'导出脱敏报告')).toBeDisabled()
  fail = false
  await btn(page,'重新诊断').click()
  await expect(diagnostic(page)).toContainText('健康检查未通过')
  blocked.shift()()
  await expect(diagnostic(page)).not.toContainText('启动阶段')
  await expect(page.locator('.inspector')).toContainText('beta')
  const waiting = page.waitForEvent('download')
  await btn(page,'导出脱敏报告').click()
  const text = await readFile(await (await waiting).path(),'utf8')
  expect(text).not.toMatch(/secret|beta|9088|80\/tcp|bbbbbbbb/)
  expect(JSON.parse(text).failures).toBe(4)
  await btn(diagnostic(page),'secret-network').click()
  await expect(page.locator('.resource-list')).toContainText('没有匹配的网络')
  await expect(page.locator('.resource-detail')).toHaveCount(0)
})
