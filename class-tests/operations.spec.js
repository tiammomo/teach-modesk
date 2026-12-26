import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import axe from 'axe-core'

const button = (p, name) => p.getByRole('button', { name, exact: true })

test('批量停止按勾选服务执行，跳过未选，部分失败不自动重试', async ({ page }) => {
  const calls = []
  const running = new Set(['api', 'data', 'shell'])
  await page.route('**/api/modesk/*', async (route) => {
    const req = route.request()
    if (req.method() === 'GET')
      return route.fulfill({
        json: {
          mode: 'full',
          token: 'test-session',
          services: ['api', 'data', 'shell'].map((id, i) => ({
            id,
            port: 4311 + i,
            state: running.has(id) ? 'ready' : 'stopped',
          })),
        },
      })
    const { id } = req.postDataJSON()
    calls.push(id)
    if (id === 'data') return route.fulfill({ status: 503, json: { error: '停止失败' } })
    running.delete(id)
    return route.fulfill({ json: { stopped: true } })
  })
  await page.goto('/')
  await button(page, '开发连接').click()
  await button(page, '运行中').click()
  await expect(page.getByRole('article')).toHaveCount(3)
  await button(page, '选择要停止的服务').click()
  const dialog = page.getByRole('dialog')
  await expect(button(dialog, '确认停止 0 项')).toBeDisabled()
  await dialog.getByLabel('ApiDesk').check()
  await button(dialog, '取消').click()
  expect(calls).toEqual([])
  await button(page, '选择要停止的服务').click()
  await dialog.getByLabel('ApiDesk').check()
  await dialog.getByLabel('DataDesk').check()
  await button(dialog, '确认停止 2 项').click()
  await expect(dialog.getByRole('alert')).toContainText('DataDesk')
  await button(dialog, '关闭').click()
  await expect(page.getByRole('article')).toHaveCount(2)
  expect(calls.sort()).toEqual(['api', 'data'])
})

test('确认前发现服务端口变化，不会把停止指令发到新的会话', async ({ page }) => {
  let port = 4311
  let changed = 0
  await page.route('**/api/modesk/*', (route) => {
    if (route.request().method() !== 'GET') changed++
    return route.fulfill({
      json: { mode: 'full', token: 'local', services: [{ id: 'api', port, state: 'ready' }] },
    })
  })
  await page.setViewportSize({ width: 320, height: 750 })
  await page.goto('/')
  await button(page, '开发连接').click()
  await button(page, '选择要停止的服务').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('ApiDesk').check()
  port = 34311
  await button(dialog, '确认停止 1 项').click()
  await expect(dialog.getByRole('alert')).toContainText('没有发出停止请求')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(changed).toBe(0)
})

test('计算环境展示实时排队和脱敏耗时，默认不定时查询', async ({ page }) => {
  const row = { id: 'gpu', at: 1766577310000, device: 'cpu', ms: 2010, waitMs: 31, state: 'done' }
  const checks = []
  await page.addInitScript({ content: axe.source })
  await page.route('**/accelerator/status', (route) => {
    checks.push(route.request().headers()['x-desk-recheck'])
    return route.fulfill({
      json: {
        cpu: { threads: 8, free: 2 ** 33, total: 2 ** 34 },
        python: '3.12',
        numpy: '2.5',
        ready: true,
        cuda: false,
        waiting: 2,
        active: { id: 'train', device: 'cpu' },
        history: [
          { ...row, token: 'secret', params: { raw: true } },
          { ...row, id: '__proto__' },
        ],
      },
    })
  })
  await page.goto('/?suite=compute')
  await button(page, '检测计算环境').click()
  const environment = page.getByRole('region', { name: '计算环境' })
  await expect(environment).toContainText('TrainDesk · CPU 执行中')
  await expect(environment).toContainText('2 项排队')
  await expect(environment).toContainText('8.0 / 16.0 GiB')
  await environment.locator('summary').click()
  await expect(environment.locator('tbody tr')).toHaveCount(1)
  const download = page.waitForEvent('download')
  await button(environment, '导出耗时').click()
  const json = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(json).toEqual({ format: 'modesk-timings-1', tasks: [row] })
  expect(checks).toEqual(['1'])
  await page.setViewportSize({ width: 320, height: 770 })
  await button(page, '切换主题').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const problems = await page.evaluate(async () =>
    (
      await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
    ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  )
  expect(problems).toEqual([])
  await environment.getByRole('checkbox').check()
  await expect.poll(() => checks.length).toBeGreaterThan(1)
  await environment.getByRole('checkbox').uncheck()
  expect(checks[1]).toBeUndefined()
  await button(environment, '重新检测').click()
  await expect.poll(() => checks.at(-1)).toBe('1')
})
