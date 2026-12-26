import { test, expect } from '@playwright/test'

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function full(page) {
  await page.route('**/api/modesk/status', (route) =>
    route.fulfill({ json: { mode: 'full', services: [], token: 'browser-fixture' } }),
  )
}

test('消息管理接口须显式连接，切换服务清空凭证，窄屏可检查详情及返回', async ({ page }) => {
  await full(page)
  const requests = []
  await page.route('**/api/modesk/query/queue', (route) => {
    const body = route.request().postDataJSON()
    requests.push(body)
    return route.fulfill({
      json:
        body.action === 'list'
          ? { items: [{ name: 'orders' }], total: 1, elapsedMs: 11 }
          : {
              metrics: [{ label: '分区数', value: '4' }],
              columns: ['Leader'],
              rows: [['12']],
              elapsedMs: 6,
            },
    })
  })
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/queue/')
  await page.getByLabel('密码', { exact: true }).fill('sample-before-switch')
  await button(page, 'Kafka').click()
  await expect(page.getByLabel('端口', { exact: true })).toHaveValue('8082')
  await expect(page.getByLabel('密码', { exact: true })).toHaveValue('')
  expect(requests).toHaveLength(0)
  await button(page, '连接并读取').click()
  await button(page, 'orders').click()
  await expect(page.locator('.br-inspect')).toContainText('分区数')
  await expect(page.locator('.br-table td')).toHaveText('12')
  expect(requests.map((x) => [x.engine, x.action, x.key])).toEqual([
    ['kafka', 'list', undefined],
    ['kafka', 'detail', 'orders'],
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await button(page, '返回列表').click()
  await button(page, '断开并清空').click()
  await button(page, 'RocketMQ').click()
  await expect(page.getByLabel('端口', { exact: true })).toHaveValue('8080')
  await button(page, '本地模拟').click()
  await expect(page.locator('.qd')).toBeVisible()
  expect(requests).toHaveLength(2)
})

test('Redis 空批次可继续，游标和筛选词绑定，取消后迟到结果不会回填', async ({ page }) => {
  await full(page)
  let resume
  const held = new Promise((resolve) => {
    resume = resolve
  })
  const requests = []
  await page.route('**/api/modesk/query/cache', async (route) => {
    const body = route.request().postDataJSON()
    requests.push(body)
    if (body.action === 'detail') await held
    await route.fulfill({
      json:
        body.action === 'detail'
          ? { columns: ['值'], rows: [['late']] }
          : body.cursor
            ? { items: [{ name: 'cart:12' }], elapsedMs: 2 }
            : { items: [], cursor: '56', elapsedMs: 3 },
    })
  })
  await page.goto('/cache/')
  await page.getByLabel('匹配模式').fill('cart:*')
  await button(page, '连接并读取').click()
  await expect(page.locator('.br-list')).toContainText('本批没有匹配键')
  await page.getByLabel('匹配模式').fill('other:*')
  await button(page, '下一批').click()
  await button(page, 'cart:12').click()
  await expect.poll(() => requests.length).toBe(3)
  expect(requests[1]).toMatchObject({ cursor: '56', match: 'cart:*' })
  expect(requests[2]).toMatchObject({ action: 'detail', key: 'cart:12' })
  await button(page, '取消读取').click()
  resume()
  await button(page, '上一批').click()
  await expect(page.locator('.br-list')).toContainText('本批没有匹配键')
  await expect(page.locator('.br-inspect')).not.toContainText('late')
})
