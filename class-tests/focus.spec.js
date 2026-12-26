import { expect, test } from '@playwright/test'

const phone = { width: 375, height: 800 }
const desktop = { width: 1280, height: 800 }
const dev = process.env.CLASS_DEV === '1'

test('手机首页菜单隔离背景，关闭后还焦并保留搜索', async ({ page }) => {
  await page.setViewportSize(phone)
  await page.goto('/courses/')
  const toggle = page.getByRole('button', { name: '展开菜单' })
  const search = page.getByRole('searchbox')
  await search.fill('SQL')
  await toggle.click()
  await expect(page.getByRole('button', { name: '收起菜单' })).toBeFocused()
  await expect(page.locator('main')).toHaveJSProperty('inert', true)
  await page.keyboard.press('Tab')
  await expect(page.locator('aside :focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(search).toHaveValue('SQL')
  await toggle.click()
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await toggle.click()
  await page.setViewportSize(desktop)
  await expect(page.locator('main')).toHaveJSProperty('inert', false)
})

for (const id of ['cache', 'api']) {
  test(id + ' 手机练习任务阻止焦点进入背景，切换到桌面布局后恢复操作', async ({ page }) => {
    test.skip(dev && id === 'api', 'ApiDesk 需要先构建课堂')
    await page.setViewportSize(phone)
    await page.goto('/' + id + '/?lesson=1')
    const close = page.getByRole('button', { name: '关闭练习任务' })
    const tool = page.locator('.tool')
    const toggle = page.locator('.taskbutton')
    await expect(close).toBeFocused()
    await expect(tool).toHaveJSProperty('inert', true)
    await toggle.focus()
    await page.keyboard.press('Tab')
    await expect(close).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    await expect(tool).toHaveJSProperty('inert', false)
    await toggle.click()
    await expect(close).toBeFocused()
    if (id === 'cache') {
      await expect(page.locator('.cache-host')).toBeAttached()
      await page.keyboard.press('/')
      await expect(page.locator('dialog[open]')).toHaveCount(0)
    }
    await page.setViewportSize(desktop)
    await expect(tool).toHaveJSProperty('inert', false)
    await expect(close).toBeVisible()
  })
}

test.describe('课堂子页面', () => {
  test.skip(dev, '跨站点子页面需要先构建课堂')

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
    await page.route('**/*', route => {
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
    await page.route('**/lan-demo/workspace.js', route => route.abort())
    await page.goto('/lan/')
    await expect(page.getByRole('button', { name: '重新加载' })).toBeVisible()
  })
})
