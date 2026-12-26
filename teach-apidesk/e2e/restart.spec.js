import { test, expect } from '@playwright/test'
import { start } from '../server/core.mjs'
import * as tool from '../server/tool.mjs'

test('实际重启本机服务后重新验证，保留页面编辑，不重放旧操作', async ({page}) => {
  const calls = []
  const monitored = {
    ...tool,
    handle(context) {
      calls.push(context.path)
      return tool.handle?.(context)
    }
  }
  let local = await start({tool:monitored})
  try {
    await page.goto(local.origin)
    await expect(page.locator('.api-response .api-badge').first()).toBeVisible()
    const editor = page.getByLabel('请求地址')
    const draft = local.origin + '/demo/v1/orders?limit=7'
    await editor.fill(draft)
    const port = Number(new URL(local.origin).port)
    const original = [...calls]
    await local.close()
    local = await start({tool:monitored, port})
    await page.getByRole('button',{name:'本地服务状态'}).click()
    const panel = page.getByRole('dialog',{name:'本地服务状态'})
    const check = panel.getByRole('button',{name:'重新检查'})
    if (await check.isVisible()) await check.click()
    await expect(panel).toContainText('本地会话已过期')
    await panel.getByRole('button',{name:'重新验证'}).click()
    await expect(panel).toContainText('本机连接正常')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveValue(draft)
    expect(calls).toEqual(original)
  } finally {
    await local.close()
  }
})
