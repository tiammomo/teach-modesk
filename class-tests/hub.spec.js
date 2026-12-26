import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import axe from 'axe-core'
import { courses } from '../classroom/catalog.mjs'

const button = (page, name) => page.getByRole('button', { name })
const link = (page, name) => page.getByRole('link', { name, exact: true })
const cards = page => page.getByRole('article')

async function home(page) {
  await page.goto('/courses/')
  await expect(cards(page)).toHaveCount(courses.length)
}

async function records(page) {
  await button(page, '学习记录').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link')).toHaveCount(courses.length)
  return dialog
}

async function exportRecords(dialog, page) {
  const download = page.waitForEvent('download')
  await button(dialog, '导出记录').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('desk-progress.json')
  return JSON.parse(await readFile(await file.path(), 'utf8'))
}

test('每个工作台都有独立入口和练习入口，路线按顺序展示，收藏可跨标签页同步', async ({ page, context }) => {
  await home(page)
  for (const { name, id } of courses) {
    await expect(link(page, '打开 ' + name)).toHaveAttribute('href', '/' + id + '/')
    await expect(link(page, '打开 ' + name + ' 练习')).toHaveAttribute('href', '/' + id + '/?lesson=1')
  }
  await button(page, /^订单数据核对/).click()
  await expect(cards(page).getByRole('link', { name: /^打开 \w+Desk$/ })).toHaveText([/ApiDesk/, /DataDesk/, /DevDesk/])
  await expect(link(page, '打开 DevDesk')).toHaveAttribute('href', '/dev/')
  const peer = await context.newPage()
  await home(peer)
  await button(peer, /^我的收藏/).click()
  await expect(peer.getByText('还没有收藏')).toBeVisible()
  await button(page, '收藏 DevDesk').click()
  await expect(cards(peer)).toHaveCount(1)
  await expect(button(peer, '取消收藏 DevDesk')).toHaveAttribute('aria-pressed', 'true')
  await peer.reload()
  await button(peer, /^我的收藏/).click()
  await button(peer, '取消收藏 DevDesk').click()
  await expect(cards(peer)).toHaveCount(0)
  await expect(button(page, '收藏 DevDesk')).toHaveAttribute('aria-pressed', 'false')
  await peer.close()
})

test('组合搜索、清空和回车跳转，切换工作台按访问顺序去重', async ({ page }) => {
  await home(page)
  await button(page, /^最近使用/).click()
  await expect(page.getByText('还没有使用记录')).toBeVisible()
  await button(page, '查看全部工具').click()
  const search = page.getByRole('searchbox', { name: '搜索工具、技能或练习' })
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await search.fill('SQL    无匹配内容')
  await expect(page.getByText('没有匹配的工具')).toBeVisible()
  await search.press('Enter')
  await expect(page).toHaveURL('/courses/')
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(cards(page)).toHaveCount(courses.length)
  await search.fill('  tRaCe   503  ')
  await expect(cards(page)).toHaveCount(1)
  await expect(link(page, '打开 LogDesk')).toBeVisible()
  await search.press('Enter')
  await expect(page).toHaveURL('/log/')
  for (const [name, url] of [['CacheDesk', '/cache/'], ['LogDesk', '/log/']]) {
    await button(page, '切换工作台').click()
    const menu = page.getByRole('navigation', { name: '选择工作台' })
    await menu.getByRole('link', { name: new RegExp(name) }).click()
    await expect(page).toHaveURL(url)
  }
  await link(page, '返回实训室').click()
  await button(page, /^最近使用/).click()
  await expect(cards(page)).toHaveText([/LogDesk/, /CacheDesk/])
})

test('答错后可重试，答对后刷新仍完成，下一站和进度筛选一致', async ({ page }) => {
  await home(page)
  await link(page, '开始实训').click()
  await expect(page).toHaveURL('/api/?lesson=1')
  const task = page.getByRole('complementary', { name: '练习任务' })
  await expect(button(task, '核对答案')).toBeDisabled()
  await task.getByRole('radio', { name: '响应头不支持 JSON' }).check()
  await button(task, '核对答案').click()
  await expect(task.getByRole('alert')).toContainText('重试')
  await task.getByRole('radio', { name: '首条记录状态和预期不一致' }).check()
  await button(task, '核对答案').click()
  await expect(task).toContainText('练习已完成')
  await page.reload()
  await expect(task).toContainText('练习已完成')
  await expect(task.getByRole('link', { name: /继续学习/ })).toHaveAttribute('href', '/data/?lesson=1')
  await link(page, '返回实训室').click()
  await expect(link(page, '继续实训')).toHaveAttribute('href', '/data/?lesson=1')
  const filter = page.getByLabel('筛选练习进度')
  await filter.selectOption('done')
  await expect(cards(page)).toHaveText([/ApiDesk.*已完成/s])
  await filter.selectOption('todo')
  await expect(cards(page)).toHaveCount(courses.length - 1)
  await expect(link(page, '打开 ApiDesk')).toHaveCount(0)
  await button(page, /^订单数据核对/).click()
  await expect(filter).toHaveValue('')
  await link(page, '继续实训').click()
  await expect(page).toHaveURL('/data/?lesson=1')
})

test('合并验证格式和大小，去重并保留本机记录，确认清除仅重置进度与最近使用', async ({ page }) => {
  await home(page)
  await button(page, '收藏 LogDesk').click()
  await button(page, '切换主题').click()
  await link(page, '打开 LogDesk').click()
  await link(page, '返回实训室').click()
  const dialog = await records(page)
  const upload = json => dialog.locator('input[type=file]').setInputFiles({
    name: 'desk-progress.json', mimeType: 'application/json', buffer: Buffer.from(json)
  })
  const format = 'desk-classroom-1'
  const first = { format, completed: ['data'], favorites: ['api'] }
  for (const invalid of ['{', JSON.stringify({ ...first, format: 'other' }), JSON.stringify(first) + ' '.repeat(16384)]) {
    await upload(invalid)
    await expect(dialog.getByRole('alert')).toContainText('读取失败')
    expect(await exportRecords(dialog, page)).toEqual({ format, completed: [], favorites: ['log'] })
  }
  await upload(JSON.stringify(first))
  await expect(dialog).toBeHidden()
  await records(page)
  await upload(JSON.stringify({
    format, completed: ['api', 'data', 'api', '__proto__', null], favorites: ['api', 'cache', 'missing', 5]
  }))
  await expect(dialog).toBeHidden()
  await page.reload()
  await records(page)
  await expect(dialog).toContainText('已完成 2 / ' + courses.length)
  expect(await exportRecords(dialog, page)).toEqual({
    format, completed: ['data', 'api'], favorites: ['log', 'api', 'cache']
  })
  await button(dialog, '清除进度').click()
  await button(dialog, '取消').click()
  await expect(dialog).toContainText('已完成 2 / ' + courses.length)
  await button(dialog, '清除进度').click()
  await button(dialog, '确认清除').click()
  await expect(dialog).toContainText('已完成 0 / ' + courses.length)
  await button(dialog, '关闭').click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, /^我的收藏/).click()
  await expect(cards(page)).toHaveCount(3)
  await button(page, /^最近使用/).click()
  await expect(page.getByText('还没有使用记录')).toBeVisible()
})

test('手机抽屉选择路线，深色模式、推荐实训和练习入口跨页面保留', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await home(page)
  await button(page, '切换主题').click()
  await button(page, '展开菜单').click()
  await button(page, /^服务故障排查/).click()
  await expect(cards(page)).toHaveText([/ShellDesk/, /DockDesk/, /LogDesk/, /QueueDesk/])
  await expect(link(page, '开始实训')).toHaveAttribute('href', '/shell/?lesson=1')
  await link(page, '打开 LogDesk 练习').click()
  await expect(page).toHaveURL('/log/?lesson=1')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('complementary', { name: '练习任务' })).toContainText('操作验收')
  await page.keyboard.press('Escape')
  await link(page, '返回实训室').click()
  await expect(page.getByRole('heading', { name: '订单成功，通知却没到' })).toBeVisible()
  await button(page, '展开菜单').click()
  await button(page, '使用指南').click()
  await expect(page.getByRole('dialog')).toContainText('阅读源码')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('窄屏、平板和桌面上工具列表、卡片和学习记录无横向溢出', async ({ page }) => {
  await home(page)
  await page.evaluate(() => document.fonts.ready)
  const overflow = () => page.locator('html, main, header, .toolbar, article, dialog[open]').evaluateAll(elements =>
    elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el =>
      [el.tagName, el.querySelector('strong')?.textContent, el.scrollWidth, el.clientWidth]))
  for (const width of [320, 375, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 800 })
    for (const view of ['卡片视图', '列表视图']) {
      const toggle = button(page, view)
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      expect(await overflow(), width + 'px ' + view).toEqual([])
    }
    const dialog = await records(page)
    expect(await overflow(), width + 'px 学习记录').toEqual([])
    await button(dialog, '关闭').click()
  }
})

test('明暗主题下入口可访问性检查', async ({ page }) => {
  await page.addInitScript({ content: axe.source })
  await home(page)
  await page.evaluate(() => document.fonts.ready)
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await button(page, '切换主题').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const issues = await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished))
      const result = await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
      return result.violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])])
    })
    expect.soft(issues, theme).toEqual([])
  }
})
