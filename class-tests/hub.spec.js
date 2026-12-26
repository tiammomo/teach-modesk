import { expect, test } from '@playwright/test'
import axe from 'axe-core'
import { courses, simulators } from '../classroom/catalog.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const link = (page, name) => page.getByRole('link', { name, exact: true })
const cards = (page) => page.getByRole('article')
const retired = /练习|课程与进度|实训|待练习|教师|学员|学习记录|核对答案|开始实训|课时/

async function home(page) {
  await page.goto('/?suite=all')
  await expect(cards(page)).toHaveCount(courses.length)
}

test('工具目录可直接打开全部工具，收藏在工作区和其他标签页同步', async ({ page, context }) => {
  await home(page)
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(retired)
  await expect(page.locator('a[href*="lesson"],a[href^="/courses"]')).toHaveCount(0)
  for (const { id, name } of courses) {
    await expect(link(page, '打开 ' + name)).toHaveAttribute('href', '/' + id + '/')
  }
  const peer = await context.newPage()
  await home(peer)
  await button(peer, '已收藏').click()
  await expect(cards(peer)).toHaveCount(0)
  await link(page, '打开 LogDesk').click()
  await button(page, '收藏 LogDesk').click()
  await expect(cards(peer)).toHaveCount(1)
  await expect(button(peer, '取消收藏 LogDesk')).toHaveAttribute('aria-pressed', 'true')
  await peer.reload()
  await button(peer, '已收藏').click()
  await button(peer, '取消收藏 LogDesk').click()
  await expect(cards(peer)).toHaveCount(0)
  await expect(button(page, '收藏 LogDesk')).toHaveAttribute('aria-pressed', 'false')
  await peer.close()
})

test('按组合搜索、清空和回车跳转，切换工作台按访问顺序去重', async ({ page }) => {
  await home(page)
  await button(page, '最近使用').click()
  await expect(cards(page)).toHaveCount(0)
  await button(page, '清除筛选').click()
  const search = page.getByRole('searchbox', { name: '搜索工具' })
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await search.fill('SQL    无匹配内容')
  await expect(page.getByText(/没有匹配的工具/)).toBeVisible()
  await search.press('Enter')
  await expect(page).toHaveURL('/?suite=all')
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(cards(page)).toHaveCount(courses.length)
  await search.fill('  tRaCe   503  ')
  await expect(cards(page)).toHaveCount(1)
  await expect(link(page, '打开 LogDesk')).toBeVisible()
  await search.press('Enter')
  await expect(page).toHaveURL('/log/')
  for (const [name, url] of [
    ['CacheDesk', '/cache/'],
    ['LogDesk', '/log/'],
  ]) {
    await button(page, '切换工作台').click()
    const menu = page.getByRole('navigation', { name: '选择工作台' })
    await menu.getByRole('link', { name: new RegExp(name) }).click()
    await expect(page).toHaveURL(url)
  }
  await link(page, '返回 MoDesk 工作台').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('全部工具')
  await button(page, '最近使用').click()
  await expect(cards(page)).toHaveText([/LogDesk/, /CacheDesk/])
})

test('从智能计算直达链接进入工具后返回原组合，未知链接不会覆盖当前选择', async ({ page }) => {
  await page.goto('/?suite=compute')
  await link(page, '打开 VisionDesk').click()
  await link(page, '返回 MoDesk 工作台').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('智能计算')
  await page.goto('/?suite=unknown')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('智能计算')
  await button(page, /^系统工程/).click()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('系统工程')
})

test('历史收藏夹地址回到工作台，仅剔除旧入口参数', async ({ page }) => {
  await page.goto('/courses?suite=all&lesson=1')
  await expect(page).toHaveURL('/?suite=all')
  await expect(cards(page)).toHaveCount(17)
  await page.goto('/courses/')
  await expect(page).toHaveURL('/')
  await expect(page.locator('body')).not.toContainText(retired)
  await page.goto('/log/?lesson&filter=warn#log')
  await expect(page).toHaveURL('/log/?filter=warn#log')
  await expect(page.getByRole('link', { name: '返回 MoDesk 工作台' })).toHaveAttribute('href', '/')
  await expect(page.locator('#study-task')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.classhead')).toContainText('LogDesk')
})

test('所有工作区移除题目和进度，模拟环境明确标注，桌面手机均可切换', async ({ page }) => {
  test.setTimeout(60000)
  for (const { id, name } of courses) {
    if (process.env.CLASS_DEV === '1' && (simulators.has(id) || id === 'dev')) continue
    await page.setViewportSize({ width: 320, height: 706 })
    await page.goto('/' + id + '/?lesson=1')
    const header = page.locator('.classhead')
    await expect(header).toContainText(name)
    await expect(page).toHaveTitle(new RegExp(name + ' .*MoDesk'))
    await expect(header).not.toContainText(retired)
    await expect(page.locator('#study-task,.taskbutton,.finished')).toHaveCount(0)
    if (simulators.has(id)) await expect(header).toContainText('示例环境')
    if (id === 'cache' || id === 'queue') await expect(page.locator('body')).toContainText('本地模拟')
    await button(page, '切换工作台').click()
    await expect(header.locator('[aria-current]')).toContainText(name)
    await page.keyboard.press('Escape')
    await page.evaluate(() => document.fonts.ready)
    expect(await header.evaluate((el) => el.scrollWidth - el.clientWidth), name).toBeLessThanOrEqual(1)
  }
})

test('手机端主题和收藏在导航、切换、刷新后保持一致', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await home(page)
  await button(page, '切换主题').click()
  await link(page, '打开 LogDesk').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, '收藏 LogDesk').click()
  await page.reload()
  await expect(button(page, '取消收藏 LogDesk')).toBeVisible()
  await link(page, '返回 MoDesk 工作台').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, /^全部工具/).click()
  await button(page, '已收藏').click()
  await expect(cards(page)).toHaveText([/LogDesk/])
})

test('窄屏、平板和桌面上工具卡片与搜索无横向溢出', async ({ page }) => {
  await home(page)
  await page.evaluate(() => document.fonts.ready)
  const overflow = () =>
    page
      .locator('html, main, header, article')
      .evaluateAll((elements) =>
        elements
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.tagName, el.scrollWidth, el.clientWidth]),
      )
  for (const width of [320, 375, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await overflow(), width + 'px').toEqual([])
    const search = page.getByRole('searchbox')
    await search.fill('Desk')
    expect(await overflow(), width + 'px 搜索结果').toEqual([])
    await search.press('Escape')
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
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished),
      )
      const result = await window.axe.run({
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
      return result.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])
    })
    expect.soft(issues, theme).toEqual([])
  }
})
