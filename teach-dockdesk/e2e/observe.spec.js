import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { demoStat } from '../src/metrics.mjs'

const btn = (page,name) => page.getByRole('button',{name,exact:true})
const tab = (page,name) => page.locator('.tab').filter({hasText:name}).click()
const id = 'c'.repeat(64)
const snapshot = {
  containers:[{ id,name:'sample',state:'running',ports:'',status:'Up',project:'',service:'',image:'orders' }],
  images:[], host:'unix:///var/run/docker.sock', control:false
}
async function connect(page) {
  await page.goto('/#view=containers')
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await expect(page.locator('.inspector')).toContainText('sample')
}

test('筛选错误日志，导出仅含匹配行的文本，演示启停后跟随队列恢复',async({page})=>{
  await page.goto('/#view=containers')
  const level = page.getByRole('combobox',{name:'日志级别'})
  await level.selectOption('error')
  await expect(page.locator('.log-line')).toHaveCount(1)
  const waiting = page.waitForEvent('download')
  await btn(page,'保存筛选日志').click()
  const file = await waiting
  expect(file.suggestedFilename()).toMatch(/-error\.log$/)
  const text = await readFile(await file.path(),'utf8')
  expect(text).toContain('ERROR notify-worker offline')
  expect(text).not.toMatch(/INFO|WARN/)
  await page.locator('.container-list button').filter({hasText:'notify-worker'}).click()
  await expect(btn(page,'跟随')).toBeDisabled()
  await btn(page,'启动').click()
  await btn(page,'确认启动').click()
  await page.locator('.container-list button').filter({hasText:'orders-api'}).click()
  await btn(page,'跟随').click()
  await expect(page.locator('.log-view')).toContainText('delivery queue healthy')
  await btn(page,'暂停跟随').click()
  await expect(btn(page,'跟随')).toHaveAttribute('aria-pressed','false')
})

test('演示监控可暂停、单步采样和切换容器，停止时停止展示趋势',async({page})=>{
  await page.goto('/#view=containers')
  await btn(page,'资源监控').click()
  await expect(page.locator('.chart>svg')).toHaveCount(4)
  await btn(page,'暂停采样 · 5s').click()
  const before = await page.locator('.chart b').first().innerText()
  await btn(page,'立即采样').click()
  await expect(page.locator('.chart b').first()).not.toHaveText(before)
  await page.locator('.container-list button').filter({hasText:'notify-worker'}).click()
  await expect(page.getByText('当前容器未运行。',{exact:false})).toBeVisible()
  await expect(page.locator('.chart')).toHaveCount(0)
})
test('本机监控只在主动打开后访问，隐藏页停止轮询，读取失败暂停并保留快照',async({page})=>{
  await page.clock.install()
  await page.clock.pauseAt(new Date(Date.now()+1500))
  let step = 0
  await page.route('**/api/docker/**',route=>{
    const request = route.request()
    if (request.url().endsWith('/list')) return route.fulfill({json:snapshot})
    expect(request.url()).toContain('/stats')
    expect(request.postDataJSON()).toEqual({id})
    if (++step===4) return route.fulfill({status:502,json:{error:'采样中断'}})
    return route.fulfill({json:demoStat(id,step)})
  })
  await connect(page)
  expect(step).toBe(0)
  await btn(page,'资源监控').click()
  await expect(page.locator('.chart b').first()).toHaveText(demoStat(id,1).cpu)
  await page.clock.fastForward(10000)
  expect(step).toBe(1)
  await btn(page,'自动采样 · 5s').click()
  await expect(page.locator('.chart b').first()).toHaveText(demoStat(id,2).cpu)
  const hide = hidden=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
    document.dispatchEvent(new Event('visibilitychange'))
  },hidden)
  await hide(true)
  await page.clock.fastForward(20000)
  expect(step).toBe(2)
  await hide(false)
  await expect(page.locator('.chart b').first()).toHaveText(demoStat(id,3).cpu)
  await page.clock.fastForward(5100)
  await expect(page.getByRole('alert')).toContainText('采样中断')
  await expect(page.locator('.chart b').first()).toHaveText(demoStat(id,3).cpu)
  await page.clock.fastForward(10000)
  expect(step).toBe(4)
})
test('网络和数据卷只按需加载，离开标签后忽略慢响应',async({page})=>{
  let release
  const blocked = new Promise(resolve=>{ release=resolve })
  const calls=[]
  await page.route('**/api/docker/**',async route=>{
    const type = route.request().url().split('/').pop()
    calls.push(type)
    if(type==='list') return route.fulfill({json:snapshot})
    if(type==='networks') await blocked
    return route.fulfill({json:{items:[{name:type+'-sample',driver:'local',scope:'local',project:'shop'}]}})
  })
  await connect(page)
  expect(calls).toEqual(['list'])
  await tab(page,'网络')
  await expect.poll(()=>calls.length).toBe(2)
  await tab(page,'数据卷')
  await expect(page.locator('.resource-detail')).toContainText('volumes-sample')
  release()
  await expect(page.locator('.resource-list')).not.toContainText('networks-sample')
  await tab(page,'网络')
  await expect(page.locator('.resource-list')).toContainText('networks-sample')
  await btn(page,'返回演示').click()
  await page.setViewportSize({width:320,height:750})
  await tab(page,'数据卷')
  await page.locator('button.resource-row').filter({hasText:'observability'}).click()
  await btn(page,'查看同项目容器').click()
  await expect(page.locator('.container-list button')).toHaveCount(2)
})

test('连接与列表刷新过程中可以取消，迟到的引擎响应不覆盖演示',async({page})=>{
  const pending = []
  await page.route('**/api/docker/**',async route=>{
    await new Promise(resolve => pending.push(resolve))
    await route.fulfill({json:snapshot})
  })
  await page.goto('/#view=containers')
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await expect.poll(()=>pending.length).toBe(1)
  await btn(page,'取消').click()
  pending.shift()()
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await expect.poll(()=>pending.length).toBe(1)
  pending.shift()()
  await expect(page.locator('.inspector')).toContainText('sample')
  await btn(page,'刷新数据').click()
  await expect.poll(()=>pending.length).toBe(1)
  await btn(page,'返回演示').click()
  pending.shift()()
  await expect(page.locator('.inspector')).toContainText('orders-api')
  await expect(btn(page,'连接 Docker')).toBeEnabled()
})
