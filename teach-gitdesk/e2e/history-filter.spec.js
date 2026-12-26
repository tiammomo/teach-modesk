import { test, expect } from '@playwright/test'
import axe from 'axe-core'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const filter = page => page.getByRole('dialog', { name: '筛选提交' })

test('提交条件预览、取消、组合与无结果恢复，隐藏不连续图谱并清理跨分支状态', async ({ page }) => {
  const requests = []
  page.on('request', req => { if (req.url().includes('/api/git/')) requests.push(req.url()) })
  await page.goto('/#view=history')
  const launch = button(page, '筛选提交')
  const form = filter(page)
  const rows = page.locator('button.commit-row')
  await launch.click()
  await form.getByLabel('作者').selectOption('林知夏')
  await form.getByLabel('起始日期').fill('2026-12-25')
  await form.getByLabel('结束日期').fill('2026-12-24')
  await expect(form.getByRole('alert')).toContainText('结束日期不能早于起始日期')
  await expect(button(form, '应用筛选')).toBeDisabled()
  await form.getByLabel('结束日期').fill('2026-12-25')
  await expect(form.getByRole('status')).toContainText('匹配 2 条')
  await expect(rows).toHaveCount(11)
  await button(form, '应用筛选').click()
  await expect(rows).toHaveCount(2)
  await expect(launch).toBeFocused()
  await expect(page.locator('.links circle')).toHaveCount(0)
  await expect(page.locator('.raw')).toContainText('ORDER_TTL')
  await launch.click()
  await button(form, '重置条件').click()
  await expect(form.getByRole('status')).toContainText('匹配 11 条')
  await page.keyboard.press('Escape')
  await expect(rows).toHaveCount(2)
  const query = page.getByLabel('查找提交')
  await query.fill('退款')
  await expect(page.getByText('没有匹配的提交')).toBeVisible()
  await expect(button(page, '设为比较基准')).toBeDisabled()
  await button(page, '清空筛选').click()
  await expect(query).toHaveValue('')
  await expect(rows).toHaveCount(11)
  await expect(page.locator('.links circle').first()).toBeVisible()
  await launch.click()
  await form.getByLabel('提交类型').selectOption('merge')
  await form.getByLabel('引用标记').selectOption('remotes')
  await button(form, '应用筛选').click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('合并配送')
  await button(page, '设为比较基准').click()
  await page.locator('.ref-row').getByText('feat/payment-log', { exact: true }).click()
  await expect(page.locator('.history-summary,.history-baseline')).toHaveCount(0)
  await expect(rows).toHaveCount(5)
  expect(requests).toEqual([])
})

test('历史固定基准，隐藏基准仍可比较完整提交并交换方向', async ({ page }) => {
  await page.goto('/#view=history')
  await page.locator('button.commit-row').filter({ hasText: '合并配送' }).click()
  await button(page, '设为比较基准').click()
  const compare = button(page, '比较选中提交')
  await expect(compare).toBeDisabled()
  await page.getByLabel('查找提交').fill('退款')
  await expect(page.locator('.history-baseline')).toContainText('ee4f5b8')
  await expect(compare).toContainText('b842a90')
  await compare.click()
  await expect(page.getByRole('combobox', { name: '基准' })).toHaveValue('ee4f5b8')
  await expect(page.getByRole('combobox', { name: '目标' })).toHaveValue('b842a90')
  await expect(page.locator('.stats')).toContainText('3 个文件')
  await button(page, '交换比较方向').click()
  await expect(page.locator('.line.del').filter({ hasText: 'refunded' })).toHaveCount(1)
  await button(page, '提交历史').click()
  await button(page, '移除比较基准').click()
  await expect(page.locator('.history-baseline')).toHaveCount(0)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/ee4f5b8|退款/)
})

test('320px 亮暗主题下筛选弹窗、基准栏可操作且无横向溢出', async ({ page }) => {
  await page.addInitScript({ content: axe.source })
  await page.setViewportSize({ width: 320, height: 688 })
  await page.goto('/#view=history')
  await button(page, '设为比较基准').click()
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await button(page, '筛选提交').click()
    const form = filter(page)
    await form.getByLabel('引用标记').selectOption('tags')
    await expect(button(form, '应用筛选')).toBeInViewport()
    const issues = await form.evaluate(async el => {
      await document.fonts.ready
      await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished))
      const runOnly = { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
      return (await window.axe.run(el, { runOnly })).violations.map(v => [v.id, v.nodes[0].failureSummary])
    })
    expect(issues).toEqual([])
    expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button(form, '应用筛选').click()
    await expect(button(page, '比较选中提交')).toBeInViewport()
    expect(await page.locator('.desk-main,.history-baseline,.history-head').evaluateAll(els =>
      els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))).toEqual([])
  }
})

test('引用名与完整提交标识同名时，比较仍使用历史中选中的快照', async ({ page }) => {
  const tip = 'a'.repeat(40)
  const prior = 'b'.repeat(40)
  const commit = { time: '2026-12-26T09:00:00+08:00', author: 'Demo', parents: [] }
  const calls = []
  await page.route('**/api/git/*', route => {
    const request = route.request()
    switch (new URL(request.url()).pathname) {
      case '/api/git/overview':
        return route.fulfill({ json: {
          name: 'demo', branch: 'main', tip, changes: [],
          refs: [{ type: 'heads', name: tip, hash: prior, id: 'refs/heads/' + tip }],
          commits: [{ ...commit, subject: '退款修复', hash: tip, parents: [prior] },
            { ...commit, subject: '初始提交', hash: prior }]
        } })
      case '/api/git/files':
        return route.fulfill({ json: { files: [] } })
      case '/api/git/compare':
        calls.push(request.postDataJSON())
        return route.fulfill({ json: { files: [], total: 0, added: 0, removed: 0, binary: 0 } })
      default:
        return route.abort()
    }
  })
  await page.goto('/#view=history')
  await button(page, '打开仓库').click()
  await page.getByLabel('仓库根目录的绝对路径').fill('/lesson/demo')
  await button(page, '只读打开').click()
  await page.locator('button.commit-row').filter({ hasText: '初始提交' }).click()
  await button(page, '设为比较基准').click()
  await page.locator('button.commit-row').filter({ hasText: '退款修复' }).click()
  await button(page, '比较选中提交').click()
  await expect.poll(() => calls).toEqual([{ repo: '/lesson/demo', base: prior, oid: tip }])
})
