import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import axe from 'axe-core'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
test('导入日志支持精确时间窗口和跨级别搜索，预览与导出一致，取消和导入恢复时间状态', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.addInitScript({ content: axe.source })
  await page.goto('/log/')
  await button(page, '切换主题').click()
  await button(page, '导入日志').click()
  await page
    .getByLabel('粘贴日志')
    .fill(
      [
        '2026-12-08 16:00:00.099 INFO [queue] before',
        '2026-12-08 16:00:00.100 WARN [queue] delayed',
        '2026-12-08 16:00:00.100 ERROR [mail] offline',
        '2026-12-08 16:00:00.101 INFO [queue] after',
        'WARN undated',
      ].join('\n'),
    )
  await button(page, '开始导入').click()
  const results = page.locator('.records .record')
  await expect(results).toHaveCount(5)
  await button(page, '时间范围').click()
  const dialog = page.getByRole('dialog', { name: '时间范围' })
  await expect(dialog).toContainText('1 条无时间记录')
  const start = dialog.getByLabel('开始时间'),
    end = dialog.getByLabel('结束时间')
  await start.fill('2026-12-08T16:00:00.102')
  await expect(dialog.getByRole('alert')).toContainText('不能早于')
  await expect(button(dialog, '应用')).toBeDisabled()
  await start.fill('2026-12-08T16:00:00.100')
  await end.fill('2026-12-08T16:00:00.100')
  await expect(dialog.getByRole('status')).toContainText('匹配 2 条')
  const violations = await dialog.evaluate(async (el) =>
    (await window.axe.run(el, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map(
      (v) => [v.id, v.nodes[0].failureSummary],
    ),
  )
  expect(violations).toEqual([])
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button(dialog, '应用').click()
  await expect(results).toHaveCount(2)
  await expect(page.getByRole('button', { name: /^全部/ }).first()).toContainText('2')
  await page.getByRole('button', { name: /^WARN/ }).click()
  await expect(results).toHaveCount(1)
  await page.getByLabel('搜索日志').fill('queue')
  await expect(results).toHaveCount(1)
  await button(page, '时间范围').click()
  await button(dialog, '全部时段').click()
  await page.keyboard.press('Escape')
  await button(page, '清空搜索').click()
  await page.getByRole('button', { name: /^WARN/ }).click()
  await expect(results).toHaveCount(2)
  await button(page, '导出结果').click()
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, '下载 JSONL').click()])
  const lines = (await readFile(await download.path(), 'utf8')).split('\n')
  expect(lines.map((line) => JSON.parse(line).message)).toEqual(['[mail] offline', '[queue] delayed'])
  await button(page, '清除时间范围').click()
  await expect(results).toHaveCount(5)
  await button(page, '时间范围').click()
  await button(dialog, '最后 1 分钟').click()
  await button(dialog, '应用').click()
  await expect(results).toHaveCount(4)
  await button(page, '恢复示例').click()
  await expect(button(page, '清除时间范围')).toHaveCount(0)
})

test('反向拖选和 Shift 键扩选日志分布柱，统计、分布高亮和结果数联动', async ({ page }) => {
  await page.goto('/log/')
  const bars = page.locator('.bars button')
  const active = page.locator('.bars [aria-pressed=true]')
  const results = page.locator('.records .record')
  await expect(bars).toHaveCount(60)
  const count = async (index) =>
    Number((await bars.nth(index).getAttribute('aria-label')).match(/，(\d+) 条日志$/)[1])
  const expected = (await count(0)) + (await count(1)) + (await count(2))
  await bars.nth(2).hover()
  await page.mouse.down()
  await bars.first().hover()
  await page.mouse.up()
  await expect(active).toHaveCount(3)
  await expect(results).toHaveCount(expected)
  await button(page, '清除时间范围').click()
  await bars.first().focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(active).toHaveCount(3)
  await expect(results).toHaveCount(expected)
  await page.keyboard.press('Escape')
  await expect(active).toHaveCount(0)
  await bars.nth(2).click()
  await bars.first().click({ modifiers: ['Shift'] })
  await expect(results).toHaveCount(expected)
  await page.getByLabel('筛选服务').selectOption('notify-worker')
  await expect(button(page, '清除时间范围')).toBeVisible()
})
