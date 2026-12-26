import { test, expect } from '@playwright/test'
import { start } from '../../scripts/start-test-desk.mjs'

test('实际重启本机服务后重新验证，保留页面编辑，不重放旧操作', async ({page}) => {
  const calls = []
  page.on('request',request=>{
    const path=new URL(request.url()).pathname
    if(path.startsWith('/api/') && path!=='/api/desk/status') calls.push(path)
  })
  let local = await start()
  try {
    await page.goto(local.origin+'/#view=history')
    await expect(page.locator('.desk-main').first()).toBeVisible()
    const editor = page.locator('.desk-sidebar .side-search input')
    await editor.fill('保留本页输入')
    const port = Number(new URL(local.origin).port)
    const original = [...calls]
    await local.close()
    local = await start({port})
    await page.getByRole('button',{name:'本地服务状态'}).click()
    const panel = page.getByRole('dialog',{name:'本地服务状态'})
    const check = panel.getByRole('button',{name:'重新检查'})
    if (await check.isVisible()) await check.click()
    await expect(panel).toContainText('本地会话已过期')
    await panel.getByRole('button',{name:'重新验证'}).click()
    await expect(panel).toContainText('本机连接正常')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveValue('保留本页输入')
    expect(calls).toEqual(original)
  } finally {
    await local.close()
  }
})
