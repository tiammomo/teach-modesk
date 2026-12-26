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
