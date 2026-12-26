import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('示例数据库、筛选、导出和表结构', async ({page}) => {
  await page.goto('/')
  const grid = page.locator('.db-grid')
  await expect(grid).toContainText('林知夏')
  await page.getByLabel('筛选结果').fill('MO20261208108')
  await expect(grid.locator('tbody tr')).toHaveCount(1)
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTitle('导出筛选后的全部结果').click()
  ])
  const csv = await readFile(await file.path(),'utf8')
  expect(csv).toContain('林知夏')
  expect(csv).not.toContain('MO20261208107')
  await page.getByRole('button',{name:'表结构'}).click()
  await expect(grid).toContainText('customer_id')
  await page.locator('.db-table-row').getByText('products',{exact:true}).click()
  await expect(page.locator('.tab.active')).toContainText('products')
  await expect(grid.locator('tbody tr').first()).toBeVisible()
})

test('在 SQL 编辑器执行查询并验证写操作被拒绝', async ({page}) => {
  await page.goto('/')
  await expect(page.locator('.db-grid')).toBeVisible()
  await page.getByTitle('新建查询').click()
  const editor = page.locator('.cm-content')
  await editor.fill("SELECT 'local-fixture' AS name")
  await page.locator('.db-go').click()
  await expect(page.locator('.db-grid')).toContainText('local-fixture')
  await editor.fill('DELETE FROM orders')
  await page.locator('.db-go').click()
  await expect(page.locator('.db-failure')).toContainText('只读')
})
