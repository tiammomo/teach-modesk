import { test, expect } from '@playwright/test'
import { storeKey } from '../classroom/progress.mjs'

test('保留旧版本存档，只迁移收藏、最近使用和主题，不记录完成事件', async ({ page }) => {
  const previous = { theme: 'dark', stars: ['api'], recent: ['data'], done: ['gpu', 'log'], track: 'order' }
  await page.addInitScript((old) => {
    if (!localStorage.getItem('moyuan.classroom.v1'))
      localStorage.setItem('moyuan.classroom.v1', JSON.stringify(old))
  }, previous)
  await page.goto('/courses/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('button', { name: '取消收藏 ApiDesk', exact: true })).toBeVisible()
  await page.goto('/log/?lesson=1')
  await page.getByRole('button', { name: '收藏 LogDesk', exact: true }).click()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('desk-complete', { detail: 'log' })))
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('moyuan.classroom.v1')))).toEqual(
    previous,
  )
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), storeKey)).toEqual({
    theme: 'dark',
    stars: ['log', 'api'],
    recent: ['log', 'data'],
  })
  await expect(page.locator('.hub-notice')).toHaveCount(0)
})

test('本地存储空间不足时保留本页设置，恢复写入后可重试保存', async ({ page }) => {
  await page.addInitScript((key) => {
    const save = Storage.prototype.setItem
    window.blockWrites = true
    Storage.prototype.setItem = function (k, value) {
      if (window.blockWrites && k === key) throw new DOMException('配额已满', 'QuotaExceededError')
      return save.call(this, k, value)
    }
  }, storeKey)
  await page.goto('/log/')
  const alert = page.getByRole('alert').filter({ hasText: '浏览器无法保存偏好设置' })
  await expect(alert).toBeVisible()
  await page.getByRole('button', { name: '收藏 LogDesk', exact: true }).click()
  await expect(page.getByRole('button', { name: '取消收藏 LogDesk' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.evaluate(() => (window.blockWrites = false))
  await alert.getByRole('button', { name: '重试保存' }).click()
  await expect(alert).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: '取消收藏 LogDesk' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(alert).toHaveCount(0)
})
