import { test, expect } from '@playwright/test'
import axe from 'axe-core'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const panel = (page, name) => page.frameLocator('iframe[title="' + name + ' 面板"]')
const noOverflow = async (page) =>
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('html,header,main,dialog[open]')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.tagName),
    ),
  ).toEqual([])

test('筛选当前组合与全局搜索，切换组合自动清除过滤', async ({ page }) => {
  await page.goto('/')
  await button(page, '已收藏').click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await button(page, '清除筛选').click()
  await button(page, '收藏 DataDesk').click()
  await button(page, '已收藏').click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('searchbox').fill('ssh')
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByRole('button', { name: /^系统工程/ }).click()
  await expect(page.getByRole('article')).toHaveCount(6)
  await expect(button(page, '全部')).toHaveAttribute('aria-pressed', 'true')
})

test('并排查看订单请求和查询结果，切换与重排保留两个面板内的临时编辑', async ({ page }) => {
  test.skip(process.env.CLASS_DEV === '1', '需要已构建课堂')
  const changes = []
  page.on('request', (r) => {
    if (r.url().includes('/api/modesk/') && r.method() !== 'GET') changes.push(r.url())
  })
  await page.goto('/')
  await button(page, '并排联查').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'LogDesk').click()
  await button(dialog, 'GitDesk').click()
  await expect(button(dialog, 'DevDesk')).toBeDisabled()
  await button(dialog, '开始联查').click()
  await expect(page).toHaveURL(/bench\/?\?tools=api,data,log,git$/)
  const api = panel(page, 'ApiDesk').frameLocator('iframe')
  const db = panel(page, 'DataDesk').frameLocator('iframe')
  await expect(api.locator('.api-response .api-badge').first()).toContainText('200')
  await expect(db.locator('.db-grid')).toContainText('林知夏')
  await api.getByLabel('参数值1').fill('shipping')
  await db.getByLabel('筛选结果').fill('MO20261208108')
  await expect(db.locator('.db-grid tbody tr')).toHaveCount(1)
  const sep = page.getByRole('separator')
  await sep.press('ArrowLeft')
  await expect(sep).toHaveAttribute('aria-valuenow', '48')
  await sep.press('Enter')
  await expect(sep).toHaveAttribute('aria-valuenow', '50')
  const bounds = await sep.boundingBox()
  await page.mouse.move(bounds.x + 5, bounds.y + 5)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 130, bounds.y + 10)
  await page.mouse.up()
  expect(Number(await sep.getAttribute('aria-valuenow'))).toBeGreaterThan(55)
  await button(page, '交换左右栏').click()
  await button(page, '切换至 LogDesk').click()
  await expect(panel(page, 'LogDesk').locator('.classhead')).toBeVisible()
  await button(page, '切换至 ApiDesk').click()
  await expect(api.getByLabel('参数值1')).toHaveValue('shipping')
  await button(page, '专注当前栏').click()
  await expect(page.locator('iframe:visible')).toHaveCount(1)
  await button(page, '恢复双栏').click()
  await expect(db.getByLabel('筛选结果')).toHaveValue('MO20261208108')
  await page.setViewportSize({ width: 320, height: 700 })
  await expect(page.locator('iframe:visible')).toHaveCount(1)
  await noOverflow(page)
  await button(page, '切换至 DataDesk').click()
  await button(page, '调整联查工具').click()
  await noOverflow(page)
  await button(dialog, 'LogDesk').click()
  await expect(dialog.getByRole('alert')).toContainText('LogDesk')
  await button(dialog, '确认移除并应用').click()
  await expect(page).toHaveURL(/tools=api,data,git$/)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(api.getByLabel('参数值1')).toHaveValue('shipping')
  await expect(db.getByLabel('筛选结果')).toHaveValue('MO20261208108')
  await page.getByRole('link', { name: '返回 MoDesk 工作台' }).click()
  await button(page, '最近使用').click()
  await expect(page.getByRole('article')).toHaveCount(2)
  expect(changes).toEqual([])
})

test('异常联查链接不发起连接，调节工具弹窗支持窄屏、键盘和 WCAG', async ({ page }) => {
  await page.addInitScript({ content: axe.source })
  await page.goto('/bench/?tools=api,https://example.invalid')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('联查链接无效')
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('link', { name: '返回 MoDesk' }).click()
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 720 })
    await button(page, '并排联查').click()
    await noOverflow(page)
    await button(page.getByRole('dialog'), 'ApiDesk').click()
    await expect(button(page, '开始联查')).toBeDisabled()
    const violations = await page.evaluate(async () =>
      (
        await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
      ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    )
    expect(violations).toEqual([])
    await page.keyboard.press('Escape')
    await expect(button(page, '并排联查')).toBeFocused()
    await button(page, '切换主题').click()
  }
})
