import { expect, test } from '@playwright/test'

const phone = { width: 375, height: 800 }
const desktop = { width: 1280, height: 800 }
const dev = process.env.CLASS_DEV === '1'

test('手机切换器支持键盘查找、筛选和回到当前工具', async ({ page }) => {
  await page.setViewportSize(phone)
  await page.goto('/log/')
  const trigger = page.getByRole('button', { name: '切换工作台' })
  const menu = page.getByRole('navigation', { name: '选择工作台' })
  await trigger.click()
  await expect(menu.locator('[aria-current]')).toBeFocused()
  await page.keyboard.press('/')
  const query = menu.getByRole('searchbox')
  await expect(query).toBeFocused()
  await query.fill('none-matches')
  await expect(menu.getByRole('status')).toContainText('未找到工具')
  await query.fill('SQL')
  await expect(menu.getByRole('link')).toHaveCount(1)
  await query.press('ArrowDown')
  await expect(menu.getByRole('link', { name: /DataDesk/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(query).toHaveValue('')
  await expect(menu.getByRole('link')).toHaveCount(17)
  await query.fill('QueueDesk')
  await query.press('Enter')
  await expect(page).toHaveURL('/queue/')
})

for (const id of ['cache', 'api']) {
  test(id + ' 旧链接直接进入工具，切换屏幕大小后保持可操作', async ({ page }) => {
    test.skip(dev && id === 'api', 'ApiDesk 需要先构建')
    await page.setViewportSize(phone)
    await page.goto('/' + id + '/?lesson=1')
    await expect(page).toHaveURL('/' + id + '/')
    const tool = page.locator('.tool')
    await expect(page.locator('#study-task,.taskbutton')).toHaveCount(0)
    await expect(tool).toHaveJSProperty('inert', false)
    await page.getByRole('button', { name: '切换工作台' }).click()
    const current = page.locator('#desk-switch-list [aria-current]')
    await expect(current).toBeFocused()
    await page.setViewportSize(desktop)
    await current.click()
    await expect(page.getByRole('button', { name: '切换工作台' })).toBeFocused()
    await expect(tool).toHaveJSProperty('inert', false)
    if (id === 'cache') await expect(page.locator('.cache-host')).toBeAttached()
    else await expect(page.frameLocator('iframe').locator('.api-send')).toBeVisible()
  })
}

test.describe('工具子页面', () => {
  test.skip(dev, '跨站点子页面需要先构建')

  test('切换器支持键盘关闭，进入子工作台时自动收起', async ({ page }) => {
    await page.goto('/api/')
    const trigger = page.getByRole('button', { name: '切换工作台' })
    const menu = page.getByRole('navigation', { name: '选择工作台' })
    await trigger.click()
    await expect(menu.locator('[aria-current]')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await expect(menu).toBeHidden()
    await trigger.click()
    await page.frameLocator('iframe').locator('.api-send').click()
    await expect(menu).toBeHidden()
  })

  test('子页面丢失时忽略无关就绪消息，超时后可重新加载', async ({ page }) => {
    await page.clock.install()
    await page.route('**/*', (route) => {
      const request = route.request()
      return request.resourceType() === 'document' && request.frame() !== page.mainFrame()
        ? route.abort()
        : route.continue()
    })
    await page.goto('/api/')
    await expect(page.locator('iframe')).toBeAttached()
    await page.evaluate(() => window.postMessage({ type: 'desk-ready' }, location.origin))
    await page.clock.fastForward(10000)
    await expect(page.getByRole('alert')).toContainText('暂时无法打开工作台')
    await page.unrouteAll()
    await page.getByRole('button', { name: '重新加载' }).click()
    await expect(page.frameLocator('iframe').locator('.api-send')).toBeVisible()
    await expect(page.locator('.issue')).toHaveCount(0)
  })

  test('LanDesk 静态页脚本缺失时给出恢复入口', async ({ page }) => {
    await page.route('**/lan-demo/workspace.js', (route) => route.abort())
    await page.goto('/lan/')
    await expect(page.getByRole('button', { name: '重新加载' })).toBeVisible()
  })
})
