import { test, expect } from '@playwright/test'

const btn = (page,name) => page.getByRole('button',{name,exact:true})
const pick = (page,name) => page.locator('.container-list button').filter({hasText:name}).click()
const row = page => page.locator('.container-list button')
const tab = (page,name) => page.locator('.tab').filter({hasText:name}).click()

test('离线排障、演示启停、取消、重置均不连接 Docker', async ({page}) => {
  const calls = []
  page.on('request',r=>{if (r.url().includes('/api/docker/')) calls.push(r.url())})
  await page.goto('/#view=containers')
  await expect(row(page)).toHaveCount(7)
  await page.getByRole('searchbox',{name:'搜索日志'}).fill('notify')
  await expect(page.locator('.log-line')).toHaveCount(1)
  await expect(page.locator('.log-line')).toContainText('notify-worker offline')
  await pick(page,'notify-worker')
  await expect(page.locator('.log-view')).toContainText('smtp service unavailable')
  await btn(page,'启动').click()
  await btn(page,'取消').click()
  await expect(btn(page,'启动')).toBeVisible()
  for (const action of ['启动','重启','停止']) {
    await btn(page,action).click()
    await expect(page.getByRole('dialog')).toContainText('notify-worker')
    await btn(page,'确认'+action).click()
    await expect(page.locator('.log-view')).toContainText('已'+action)
  }
  await btn(page,'重置演示数据').click()
  await pick(page,'notify-worker')
  await expect(page.locator('.log-view')).not.toContainText('已停止')
  expect(calls).toHaveLength(0)
})

test('从 Compose 和镜像进入容器详情，窄屏支持日志展开和筛选', async ({page}) => {
  await page.setViewportSize({width:375,height:800})
  await page.goto('/#view=containers')
  await tab(page,'Compose')
  await page.locator('button.project-row').filter({hasText:'moyuan-store'}).click()
  await expect(row(page)).toHaveCount(5)
  await page.getByRole('searchbox',{name:'筛选当前列表'}).fill('8080')
  await expect(row(page)).toHaveCount(1)
  await btn(page,'详情').click()
  await expect(page.locator('dl')).toContainText('8080:8080')
  await tab(page,'镜像')
  await page.locator('button.image-row').filter({hasText:'postgres'}).click()
  await expect(row(page)).toHaveCount(1)
  await expect(page.locator('dl')).toContainText('postgres:16-alpine')
  await btn(page,'日志').click()
  await btn(page,'展开面板').click()
  await expect(page.locator('.container-list')).toBeHidden()
  await expect(page.locator('.log-view')).toContainText('checkpoint complete')
  await btn(page,'显示列表').click()
  await expect(row(page)).toBeVisible()
})

const fixture = {
  host:'unix:///var/run/docker.sock', control:false, images:[],
  containers:['alpha','beta'].map((name,i)=>({
    id:(i?'b':'a').repeat(64),name,image:'test',ports:'',project:'',service:'',state:'running',status:'Up'
  }))
}
test('本机只读接入，切换容器与刷新时屏蔽旧日志', async ({page}) => {
  let resolve
  const deferred = new Promise(done => {resolve=done})
  let revision = 1
  const seen = []
  await page.route('**/api/docker/**',async route=>{
    const req = route.request()
    if (req.url().endsWith('/list')) return route.fulfill({json:fixture})
    const {id} = req.postDataJSON()
    seen.push(id)
    if (id.startsWith('a')) await deferred
    await route.fulfill({json:{text:(id.startsWith('a')?'ALPHA':'BETA')+' '+revision}})
  })
  await page.goto('/#view=containers')
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await expect(row(page)).toHaveCount(2)
  await expect(btn(page,'停止')).toHaveCount(0)
  expect(seen).toHaveLength(0)
  await btn(page,'日志').click()
  await expect.poll(()=>seen.length).toBe(1)
  await pick(page,'beta')
  await btn(page,'日志').click()
  await expect(page.locator('.log-view')).toContainText('BETA 1')
  resolve()
  revision = 2
  await btn(page,'刷新数据').click()
  await expect(page.locator('.log-view')).toContainText('BETA 2')
  await expect(page.locator('.log-view')).not.toContainText('ALPHA')
  await btn(page,'返回演示').click()
  await expect(row(page)).toHaveCount(7)
})
test('Docker 未运行时显示可恢复提示，保留演示', async ({page})=>{
  await page.route('**/api/docker/**',route=>route.fulfill({status:502,json:{error:'引擎尚未启动'}}))
  await page.goto('/#view=containers')
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await expect(page.getByRole('alert')).toContainText('引擎尚未启动')
  await btn(page,'取消').click()
  await expect(row(page)).toHaveCount(7)
})
