import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import axe from 'axe-core'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const query =
  "SELECT 1 AS id, 'alpha' AS tag, NULL AS note UNION ALL SELECT 2, 'Beta', '' UNION ALL SELECT 3, 'gamma', 'NULL' UNION ALL SELECT 4, 'delta', 'Done'"
async function start(page) {
  await page.goto('/')
  await expect(page.locator('.db-grid tbody tr')).toHaveCount(25)
  await page.getByTitle('新建查询').click()
  await page.locator('.cm-content').fill(query)
  await page.locator('.db-go').click()
  await expect(page.locator('.db-grid tbody tr')).toHaveCount(4)
  await button(page, '按列筛选').click()
  const dialog = page.getByRole('dialog', { name: '按列筛选' })
  await button(dialog, '组合条件').click()
  return dialog
}

test('组合条件支持预览、切换任意/全部、取消、排序和导出，沿用筛选且不重查数据库', async ({ page }) => {
  let queries = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/query')) queries++
  })
  const dialog = await start(page)
  const first = dialog.getByRole('group', { name: '条件 1' })
  await first.getByLabel('比较方式').selectOption('range')
  await first.getByLabel('下限').fill('3')
  await first.getByLabel('上限').fill('1')
  await expect(dialog).toContainText('下限不能高于上限')
  await expect(button(dialog, '应用')).toBeDisabled()
  await first.getByLabel('上限').fill('4')
  await button(dialog, '添加条件').click()
  const second = dialog.getByRole('group', { name: '条件 2' })
  await second.getByLabel('字段').selectOption({ label: 'tag' })
  await second.getByLabel('比较值').fill('ALP')
  await expect(dialog.getByRole('status')).toHaveText('2 条 · 匹配 0 行')
  await button(dialog, '任意条件').click()
  await expect(dialog.getByRole('status')).toHaveText('2 条 · 匹配 3 行')
  await button(dialog, '勾选列值').click()
  await dialog.getByLabel('筛选列').selectOption({ label: 'id' })
  await expect(dialog.getByRole('checkbox', { name: '2', exact: true })).toHaveCount(0)
  for (const name of ['1', '4']) await dialog.getByRole('checkbox', { name, exact: true }).check()
  await expect(dialog.getByRole('status')).toHaveText('1 列 + 2 条 · 匹配 2 行')
  await button(dialog, '应用').click()
  await expect(page.locator('.db-pages')).toContainText('匹配 2 / 4 行')
  await button(page, '编辑条件组').click()
  await button(dialog, '全部条件').click()
  await button(dialog, '清空条件').click()
  await page.keyboard.press('Escape')
  await expect(button(page, '编辑条件组')).toContainText('任意')
  await button(page, '列统计').click()
  await expect(page.getByRole('dialog')).toContainText('基于当前筛选后的 2 行')
  await page.keyboard.press('Escape')
  await button(page, 'id').click()
  await button(page, 'id').click()
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, '导出 JSON').click()])
  expect(JSON.parse(await readFile(await download.path(), 'utf8')).rows).toEqual([
    [4, 'delta', 'Done'],
    [1, 'alpha', null],
  ])
  await button(page, '移除条件组').click()
  await expect(page.locator('.db-chip')).toHaveCount(1)
  await button(page, '清空全部').click()
  await expect(page.locator('.db-grid tbody tr')).toHaveCount(4)
  expect(queries).toBe(2)
})

test('手机深色筛选识别 NULL 和空字符串，键盘应用、重跑清理与对话框无障碍', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript({ content: axe.source })
  const dialog = await start(page)
  await dialog.getByLabel('字段').selectOption({ label: 'note' })
  await dialog.getByLabel('比较方式').selectOption('null')
  await button(dialog, '添加条件').click()
  const second = dialog.getByRole('group', { name: '条件 2' })
  await second.getByLabel('字段').selectOption({ label: 'note' })
  await second.getByLabel('比较方式').selectOption('empty')
  await button(dialog, '任意条件').click()
  await expect(dialog.getByRole('status')).toContainText('匹配 2 行')
  const violations = await dialog.evaluate(async (el) =>
    (await window.axe.run(el, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map(
      (v) => [v.id, v.nodes[0].failureSummary],
    ),
  )
  expect(violations).toEqual([])
  for (const selector of ['.db-column-dialog', '.db-rules', '.db-rule', '.db-apply']) {
    expect(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      selector,
    ).toBe(true)
  }
  await page.keyboard.press('Control+Enter')
  const rows = page.locator('.db-grid tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.first().locator('em')).toHaveText('NULL')
  await expect(rows.last().locator('em')).toHaveText('空字符串')
  await page.locator('.db-go').click()
  await expect(rows).toHaveCount(4)
  await expect(page.locator('.db-chip')).toHaveCount(0)
})
