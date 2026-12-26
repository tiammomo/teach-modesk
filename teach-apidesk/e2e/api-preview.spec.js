import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function response(page, body) {
  await page.route('**/api/send', route => route.fulfill({
    json: { status: 200, statusText: 'OK', bytes: Buffer.byteLength(body), ms: 1, ttfb: 1, headers: [], binary: false, body },
  }))
  await page.goto('/')
  await expect(page.locator('.api-code')).toBeVisible()
}

test('大响应仅挂载当前页，查找可跨页到达全文末尾，翻页与下载保留原文', async ({ page }) => {
  const body = Array.from({ length: 5000 }, (_, i) =>
    i === 2 || i === 4999 ? '唯一订单 MO-443' : '普通订单 · 订单跟踪记录 ' + i + ' · 状态 pending',
  ).join('\n')
  await response(page, body)
  const paging = page.getByRole('group', { name: '响应分页' })
  const number = paging.getByLabel('响应页码')
  await expect(page.locator('.code-line')).toHaveCount(120)
  await expect(number).toHaveValue('1')
  await page.keyboard.press('Control+f')
  const query = page.getByLabel('查找响应正文')
  await query.fill('MO-443')
  await expect(page.locator('.api-find')).toContainText('1 / 2')
  await query.press('Shift+Enter')
  await expect(page.locator('mark.current')).toBeInViewport()
  await expect(page.locator('.code-line').last()).toContainText('5000')
  await expect(paging.getByTitle('响应下一页')).toBeDisabled()
  await paging.getByTitle('响应上一页').click()
  await expect(page.locator('.api-find')).toContainText('– / 2')
  await page.getByTitle('下一个匹配项').click()
  await expect(page.locator('.api-find')).toContainText('2 / 2')
  await query.press('Escape')
  await number.fill('2')
  await number.press('Enter')
  await expect(page.locator('.code-no').first()).toHaveText('121')
  await number.fill('0')
  await number.press('Enter')
  await expect(number).toHaveValue('2')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTitle('下载响应体').click()])
  expect(await readFile(await file.path(), 'utf8')).toEqual(body)
})

test('窄屏可查看跨页 JSON 字段，切换原始内容后自动定位对应命中', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const text = '[' + '{"id":1},'.repeat(6000) + '{"id":9007199254740993}]'
  await response(page, text)
  await page.getByLabel('查找响应内容').click()
  const query = page.getByLabel('查找响应正文')
  await query.fill('9007199254740993')
  await expect(page.locator('.api-code mark.current')).toBeInViewport()
  await page.getByRole('button', { name: '原始', exact: true }).click()
  await expect(page.locator('.api-pages')).toContainText('第 1 行')
  await expect(page.locator('mark.current')).toBeInViewport()
  await page.getByTitle('响应自动换行').click()
  await expect(page.locator('mark.current')).toBeInViewport()
  expect(await page.locator('.api-code').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await expect(page.getByTitle('响应下一页')).toBeInViewport()
  await expect(page.getByTitle('响应上一页')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('JSON 大列表的首屏及高频词查找保持有界，缩小关键词可定位末条记录', async ({ page }) => {
  const body = JSON.stringify(Array.from({ length: 1550 }, (_, id) => ({
    id, state: 'active', title: 'alpha delta', cost: 123.456,
  })))
  await response(page, body)
  const nodes = page.locator('.api-code *')
  expect(await nodes.count()).toBeLessThan(900)
  await page.keyboard.press('Control+f')
  const query = page.getByLabel('查找响应正文')
  await query.fill('active')
  await expect(page.locator('.api-find')).toContainText('1 / 1000+')
  expect(await nodes.count()).toBeLessThan(900)
  await query.fill('"id": 1549')
  await expect(page.locator('.api-find')).toContainText('1 / 1')
  await expect(page.locator('mark.current').first()).toBeInViewport()
})

test('高频命中导航只标记当前命中，切换搜索词后不会留下上次高亮', async ({page}) => {
  const text = 'ab '.repeat(600000)
  await response(page, text)
  await page.keyboard.press('Control+f')
  const query = page.getByLabel('查找响应正文')
  await query.fill('ab')
  const marks = page.locator('.api-code mark')
  const active = page.locator('.api-code mark.current')
  await expect(marks).toHaveCount(1000)
  await expect(active).toHaveText('ab')
  await query.press('Shift+Enter')
  await expect(marks.last()).toHaveClass(/current/)
  await expect(active).toHaveCount(1)
  await query.fill('b ')
  await expect(marks.first()).toHaveClass(/current/)
  await expect(active).toHaveCount(1)
  expect(await active.textContent()).toBe('b ')
  await query.press('Escape')
  await expect(marks).toHaveCount(0)
})

test('跨语法片段的同一个命中整体高亮，下一条清除所有前一条片段', async ({page}) => {
  await response(page, '[{"id":7},{"id":7}]')
  await page.keyboard.press('Control+f')
  const query = page.getByLabel('查找响应正文')
  await query.fill('"id": 7')
  const active = page.locator('.api-code mark.current')
  await expect(active).toHaveCount(3)
  await expect(page.locator('.code-line:has(mark.current)')).toHaveCount(1)
  await query.press('Enter')
  await expect(page.locator('.api-code mark').last()).toHaveClass(/current/)
  await expect(active).toHaveCount(3)
  expect((await active.allTextContents()).join('')).toBe('"id": 7')
})
