import { test, expect } from '@playwright/test'

const btn = (page,name)=>page.getByRole('button',{name,exact:true})
const members = page=>page.locator('.service-member')
const service = page=>page.getByRole('combobox',{name:'筛选 Compose 服务'})
async function selectProject(page,name) {
  await page.locator('button.tab').filter({hasText:'Compose'}).click()
  await page.locator('button.project-row').filter({hasText:name}).press('Enter')
  await expect(service(page)).toBeFocused()
}

test('Compose 异常优先、单服务过滤、恢复与返回项目列表',async({page})=>{
  await page.setViewportSize({width:320,height:750})
  await page.goto('/#view=containers')
  await selectProject(page,'moyuan-store')
  await expect(members(page)).toHaveCount(5)
  await expect(members(page).first()).toContainText('notify-worker')
  await expect(members(page).first()).toContainText('退出码 1')
  await expect(members(page).first()).toContainText('moyuan/worker:1.4.0')
  await page.getByRole('checkbox',{name:'异常优先'}).uncheck()
  await expect(members(page).first()).toContainText('orders-api')
  await service(page).selectOption('db')
  await expect(members(page)).toHaveCount(1)
  await expect(members(page)).toContainText('5432:5432')
  await service(page).selectOption({label:'全部服务'})
  await page.locator('.project-filters button').filter({hasText:'异常'}).click()
  await expect(members(page)).toHaveCount(1)
  await members(page).first().press('Enter')
  await expect(page.locator('dl')).toContainText('worker')
  await btn(page,'启动').click()
  await btn(page,'确认启动').click()
  await expect(members(page)).toHaveCount(0)
  await expect(page.locator('.project-filters')).toContainText('异常 0')
  await btn(page,'返回 Compose 项目').click()
  await expect(page.locator('button.project-row').filter({hasText:'moyuan-store'})).toBeFocused()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
})

test('Compose 多副本定位沿用已载入快照，避免重开日志或发起额外诊断',async({page})=>{
  const calls=[]
  const containers=['healthy','unhealthy'].map((status,i)=>({
    name:'shop-'+i, id:String(i).repeat(64), service:'shop', project:'orders', image:'orders:v2',
    ports:'9090/tcp', state:'running', status:'Up 5 hours ('+status+')'
  }))
  await page.route('**/api/docker/**', route=>{
    const url = route.request().url()
    calls.push(new URL(url).pathname)
    if (url.endsWith('/list')) return route.fulfill({json:{containers, images:[], control:false,host:'test'}})
    return route.fulfill({json:{text:'fixture'}})
  })
  await page.goto('/#view=containers')
  await btn(page,'连接 Docker').click()
  await btn(page,'确认连接').click()
  await btn(page,'日志').click()
  await expect(page.locator('.log-view')).toContainText('fixture')
  await selectProject(page,'orders')
  await expect(members(page).first()).toContainText('检查失败')
  await expect(members(page).first()).toContainText('2 / 2 运行')
  await members(page).last().click()
  await expect(page.locator('.inspector')).toContainText('shop-0')
  await members(page).first().click()
  await expect(page.locator('.inspector')).toContainText('shop-1')
  await expect(page.locator('dl')).toContainText('orders:v2')
  expect(calls).toEqual(['/api/docker/list','/api/docker/logs'])
})
