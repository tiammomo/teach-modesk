import { test, expect } from '@playwright/test'

test('用户停止优先于迟到的查询结果和过期响应，不覆盖连接状态', async ({page}) => {
  await page.goto('/')
  await expect(page.locator('.db-grid tbody tr')).toHaveCount(25)
  // Simulate a response already being decoded when Stop was clicked.
  await page.evaluate(() => {
    const fetch = window.fetch.bind(window)
    window.fetch = (url, init) => {
      if (url !== '/api/query' && url !== '/api/plan') return fetch(url, init)
      return new Promise(resolve => {
        window.finish = status => resolve(Response.json(
          status === 410 ? {error:'连接过期'} : {columns:['value'],rows:[[123]]}, {status}
        ))
      })
    }
  })
  for (const [type,status] of [['go',200],['go',410],['explain',410]]) {
    await page.locator('.db-'+type).click()
    await page.locator('.db-stop').click()
    await page.evaluate(code => window.finish(code), status)
    await expect(page.locator('.db-failure')).toContainText(type === 'go' ? '查询已停止' : '分析已停止')
    await expect(page.locator('.db-expired')).toHaveCount(0)
    await expect(page.locator('.db-grid')).toHaveCount(0)
  }
})

test('演示库慢加载完成后保持用户已打开的窄屏侧栏和搜索内容',async({page})=>{
  let resume
  const held=new Promise(resolve=>{resume=resolve})
  await page.route('**/api/connect',async route=>{await held;await route.continue()})
  await page.setViewportSize({width:320,height:680})
  await page.goto('/')
  const drawer=page.getByLabel('切换侧栏')
  await drawer.click()
  const search=page.locator('.side-search input')
  await search.fill('orders')
  resume()
  await expect(page.locator('.db-grid tbody tr')).toHaveCount(25)
  await expect(drawer).toHaveAttribute('aria-expanded','true')
  await expect(search).toHaveValue('orders')
  await page.getByRole('button',{name:'内容对比',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'内容对比'})).toBeVisible()
})
