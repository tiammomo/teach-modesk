import { expect, test as base } from '@playwright/test'

const test = base.extend({
  page: async ({ page }, use) => {
    // 仅读取本机离线环境及配套演示资源，发现外部请求或 WebSocket 时拦截并令测试失败。
    const blocked = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.protocol === 'http:' && url.hostname === '127.0.0.1') return route.continue()
      blocked.push(url.origin)
      return route.abort()
    })
    await page.routeWebSocket('**/*', socket => {
      blocked.push(new URL(socket.url()).origin)
      socket.close()
    })
    await use(page)
    expect(blocked).toEqual([])
  }
})

test.skip(process.env.CLASS_DEV === '1', '七个独立工具需要先构建离线环境')
test.use({ serviceWorkers: 'block' })

test.afterEach(async ({page}) => {
  await expect(page.locator('body')).not.toContainText(/课程与进度|练习任务|待练习|核对答案/)
  await expect(page.frameLocator('iframe').locator('body')).not.toContainText(/课堂|实训|练习|核对答案|课后任务/)
})

test('ApiDesk 在 HTTP 200 的响应中发现并修正业务断言', async ({ page }) => {
  await page.goto('/api/')
  const app = page.frameLocator('iframe')
  await app.getByRole('button', { name: /^校验/ }).click()
  const checks = app.getByRole('region', { name: '响应校验' })
  await expect(checks).toContainText('3 / 3 项通过')
  await app.getByLabel('参数值1').fill('shipping')
  await expect(checks).toContainText('请重新发送')
  await app.locator('.api-send').click()
  await expect(checks).toContainText('实际 "shipping"')
  await expect(app.locator('.api-response .api-badge')).toContainText('200')
  await app.getByLabel('预期值1').fill('"shipping"')
  await expect(checks).toContainText('3 / 3 项通过')
})

test('DataDesk 在查询结果中定位订单并核对城市和金额', async ({ page }) => {
  await page.goto('/data/')
  const app = page.frameLocator('iframe')
  await expect(app.locator('.db-grid')).toContainText('林知夏')
  await app.getByLabel('筛选结果').fill('MO20261208108')
  await expect(app.locator('.db-grid tbody tr')).toHaveCount(1)
  await app.getByTitle('查看第 1 行详情').click()
  for (const field of ['MO20261208108', '林知夏', '杭州', '599']) {
    await expect(app.getByRole('dialog')).toContainText(field)
  }
  await page.keyboard.press('Escape')
})

test('ShellDesk 从本地演示终端读取访问日志并找出 404 请求', async ({ page }) => {
  await page.goto('/shell/')
  const pane = page.frameLocator('iframe').locator('.ssh-pane:visible')
  await pane.locator('.xterm').click()
  for (const command of ['cd logs', 'pwd', 'cat access.log']) {
    await page.keyboard.type(command)
    await page.keyboard.press('Enter')
  }
  await expect(pane.locator('.xterm-rows')).toContainText('unknown 404')
})

test('GitDesk 对照退款修复和对应的回归测试', async ({ page }) => {
  await page.goto('/git/')
  const app = page.frameLocator('iframe')
  await app.getByRole('textbox', { name: '查找提交' }).fill('b842a90')
  await expect(app.locator('button.commit-row')).toHaveCount(1)
  await expect(app.locator('.raw')).toContainText("o.paidAt && o.status !== 'refunded'")
  await app.getByRole('button', { name: 'tests/summary.test.ts A' }).click()
  await expect(app.locator('.raw')).toContainText('excludes refunded orders')
})

test('DockDesk 定位停止的演示容器并从日志确认积压清空', async ({ page }) => {
  await page.goto('/dock/')
  const app = page.frameLocator('iframe')
  await app.getByRole('searchbox', { name: '搜索日志' }).fill('notify')
  await expect(app.locator('.log-line')).toContainText('notify-worker offline')
  await app.locator('.container-list button').filter({ hasText: 'notify-worker' }).click()
  await expect(app.locator('.log-view')).toContainText('smtp service unavailable')
  await app.getByRole('button', { name: '启动', exact: true }).click()
  await expect(app.getByRole('dialog')).toContainText('notify-worker')
  await app.getByRole('button', { name: '确认启动', exact: true }).click()
  await expect(app.locator('.log-view')).toContainText('pending=0')
})

test('DevDesk 读取格式化后的订单并按单价与数量重算金额', async ({ page }) => {
  await page.goto('/dev/')
  const app = page.frameLocator('iframe')
  const result = app.getByRole('textbox', { name: '结果文本' })
  await expect(app.locator('.dev-result')).toContainText('输入后自动更新结果')
  await app.getByRole('button', { name: '示例', exact: true }).click()
  await expect(result).toContainText('MO20261208108')
  const { items, amount } = JSON.parse(await result.innerText())
  expect(items.map(item => [item.price, item.qty])).toEqual([[429, 1], [170, 1]])
  expect(items.reduce((sum, item) => sum + item.price * item.qty, 0)).toBe(amount)
})

test('LanDesk 仅确认新增演示设备并核对事件和待确认数', async ({ page }) => {
  await page.goto('/lan/')
  const app = page.frameLocator('iframe')
  const pending = app.locator('[data-filter="pending"]')
  await expect(pending.locator('b')).toHaveText('2')
  await app.getByRole('button', { name: '模拟新设备' }).click()
  await expect(pending.locator('b')).toHaveText('3')
  await pending.click()
  const added = app.getByRole('row').filter({ hasText: '192.168.31.150' })
  await added.getByRole('button', { name: /管理/ }).click()
  await app.locator('input[name=name]').fill('会议室投影')
  await app.locator('input[name=owner]').fill('行政')
  await app.locator('input[name=known]').check()
  await app.getByRole('button', { name: '保存修改' }).click()
  await expect(pending.locator('b')).toHaveText('2')
  await app.getByText('事件记录', { exact: true }).click()
  await expect(app.locator('body')).toContainText('已确认 会议室投影 的归属')
})
