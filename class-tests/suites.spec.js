import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import axe from 'axe-core'
import { courses } from '../classroom/catalog.mjs'
import { storeKey } from '../classroom/progress.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const open = (scope, name) => scope.getByRole('link', { name: '打开 ' + name, exact: true })

test('工作台直接打开工具，支持搜索、收藏和刷新，不包含课程入口', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('开发工具')
  await expect(page.getByRole('article')).toHaveCount(4)
  await expect(button(page, '开发连接')).toHaveCount(0)
  await expect(page.locator('a[href*="lesson"],a[href*="courses"],progress')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/课堂|练习|课程|实训|学习进度/)
  await button(page, '收藏 ApiDesk').focus()
  await expect(page.getByRole('tooltip')).toHaveText('收藏工具')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await button(page, /^系统工程/).click()
  await expect(page.getByRole('article')).toHaveCount(6)
  await button(page, '智能计算').click()
  await expect(page.getByRole('article')).toHaveCount(7)
  await button(page, '工作台').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('系统工程')
  await button(page, /^全部工具/).click()
  await expect(page.getByRole('article')).toHaveCount(courses.length)
  for (const course of courses) {
    await expect(open(page, course.name)).toHaveAttribute('href', '/' + course.id + '/')
  }
  await button(page, /^开发工具/).click()
  const search = page.getByRole('searchbox', { name: '搜索工具' })
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await search.fill('db sql')
  await expect(page.getByRole('article')).toHaveCount(1)
  await button(page, '收藏 DataDesk').click()
  await search.press('Escape')
  await expect(page.getByRole('article')).toHaveCount(4)
  await page.reload()
  await button(page, '已收藏').click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(open(page, 'DataDesk')).toBeVisible()
  await expect(button(page, '取消收藏 DataDesk')).toBeVisible()
})

test('自定义跨组组合支持排序、刷新、文件共享、重命名与二次确认删除', async ({ page }) => {
  await page.goto('/')
  await button(page, '自定义组合').click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('组合名称').fill('后端基础')
  for (const name of ['ApiDesk', 'DataDesk', 'LogDesk', 'CacheDesk']) await button(editor, name).click()
  await button(editor, '上移 LogDesk').click()
  await button(editor, '保存组合').click()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('后端基础')
  await expect(page.getByRole('article')).toHaveText([/ApiDesk/, /LogDesk/, /DataDesk/, /CacheDesk/])
  const download = page.waitForEvent('download')
  await button(page, '导出组合').click()
  const downloaded = await download
  expect(downloaded.suggestedFilename()).toBe('modesk-suite.json')
  const json = JSON.parse(await readFile(await downloaded.path(), 'utf8'))
  expect(json).toEqual({ format: 'modesk-suite-1', name: '后端基础', list: ['api', 'log', 'data', 'cache'] })
  await button(page, '编辑组合').click()
  await button(editor, '移除 LogDesk').click()
  await editor.getByLabel('组合名称').fill('第一周')
  await button(editor, '保存组合').click()
  await expect(page.getByRole('article')).toHaveCount(3)
  await button(page, '自定义组合').click()
  const upload = (data) =>
    editor
      .getByLabel('导入组合')
      .setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(data) })
  for (const data of ['{', JSON.stringify({ ...json, list: ['evil'] }), ' '.repeat(16385)]) {
    await upload(data)
    await expect(editor.getByRole('alert')).toBeVisible()
  }
  await upload(JSON.stringify({ ...json, mode: 'full', url: 'https://example.invalid' }))
  await expect(editor.getByRole('status')).toBeVisible()
  await button(editor, '保存组合').click()
  await expect(page.getByRole('article')).toHaveCount(4)
  await expect(button(page, '开发连接')).toHaveCount(0)
  await button(page, '编辑组合').click()
  await button(editor, '删除组合').click()
  await button(editor, '取消').click()
  await button(editor, '删除组合').click()
  await button(editor, '确认删除组合').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('开发工具')
  await button(page, /^第一周/).click()
  await expect(page.getByRole('article')).toHaveCount(3)
})

test('计算可按需检测；无 Python 时保留浏览器工具和 CPU 引导', async ({ page }) => {
  let requests = 0
  await page.route('**/accelerator/status', (route) => {
    requests++
    return route.fulfill({ json: { ready: requests !== 1, cuda: false } })
  })
  await page.goto('/?suite=compute')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('智能计算')
  expect(requests).toBe(0)
  await button(page, '检测计算环境').click()
  await expect(page.getByRole('status')).toContainText('setup:compute')
  await expect(open(page, 'VisionDesk')).toBeVisible()
  await button(page, '重新检测').click()
  await expect(page.getByRole('status')).toContainText('当前使用 CPU')
  expect(requests).toBe(2)
})

test('本机服务仅在确认后操作，拒绝外部跳转，状态刷新和按回车搜索不会重放', async ({ page, context }) => {
  let ready = false
  let reject = true
  const calls = []
  await page.route('**/api/modesk/*', async (route) => {
    const request = route.request()
    const action = new URL(request.url()).pathname.split('/').at(-1)
    if (action === 'status') {
      return route.fulfill({
        json: {
          mode: 'full',
          token: 'test-only',
          services: [
            { id: 'api', port: 4311, state: ready ? 'ready' : 'stopped' },
            { id: 'shell', port: 9999, state: 'ready' },
          ],
        },
      })
    }
    calls.push([action, request.headers()['x-modesk-token'], request.postDataJSON()])
    if (action === 'stop') {
      ready = false
      return route.fulfill({ json: { stopped: true } })
    }
    if (reject) return route.fulfill({ json: { url: 'https://example.invalid/' } })
    ready = true
    return route.fulfill({ json: { url: 'http://127.0.0.1:4311/' } })
  })
  await context.route('http://127.0.0.1:4311/**', (route) => route.fulfill({ body: '本机 API 测试页' }))
  await page.goto('/')
  await button(page, '开发连接').click()
  await expect(button(page, '打开本机 ShellDesk')).toBeDisabled()
  const search = page.getByRole('searchbox')
  await search.fill('API')
  await search.press('Enter')
  await button(page, '打开本机 ApiDesk').click()
  await button(page, '取消').click()
  expect(calls).toEqual([])
  await button(page, '打开本机 ApiDesk').click()
  await button(page, '确认打开').click()
  await expect(page.getByRole('alert')).toContainText('地址与预期不符')
  await button(page, '关闭').click()
  reject = false
  const windowOpened = page.waitForEvent('popup')
  await button(page, '打开本机 ApiDesk').click()
  await button(page, '确认打开').click()
  const tab = await windowOpened
  await expect(tab).toHaveURL('http://127.0.0.1:4311/')
  await tab.close()
  await button(page, '再次打开 ApiDesk').click()
  await expect(page.getByRole('dialog')).toContainText('打开本机 ApiDesk')
  await button(page, '取消').click()
  await button(page, '刷新状态').click()
  await button(page, '停止 ApiDesk').click()
  await button(page, '确认停止').click()
  await expect(button(page, '停止 ApiDesk')).toHaveCount(0)
  await button(page, '工作台').click()
  await page.getByRole('link', { name: '查看 ApiDesk 示例环境' }).click()
  await page.getByRole('link', { name: '返回 MoDesk 工作台' }).click()
  await expect(button(page, '再次打开 ApiDesk')).toHaveCount(0)
  await button(page, '开发连接').click()
  await button(page, '再次打开 ApiDesk 示例环境').click()
  await expect(page).toHaveURL('/api/')
  await expect(page.locator('.classhead')).toContainText('示例环境')
  expect(calls).toEqual(['open', 'open', 'stop'].map((action) => [action, 'test-only', { id: 'api' }]))
})

test('DevDesk 本机入口不可用时禁用，浏览器版在开发连接页仍可直接再次打开', async ({ page }) => {
  let state = 'unavailable'
  await page.route('**/api/modesk/status', (route) =>
    route.fulfill({
      json: { mode: 'full', token: 'test-only', services: [{ id: 'dev', port: 4317, state }] },
    }),
  )
  await page.goto('/')
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ recent: ['dev'], recentLocal: ['dev'] }))
  }, storeKey)
  await page.reload()
  await button(page, '开发连接').click()
  const recent = button(page, '再次打开 DevDesk')
  await expect(recent).toBeDisabled()
  state = 'starting'
  await button(page, '刷新状态').click()
  await expect(page.getByRole('article', { name: 'DevDesk' })).toContainText('启动中')
  await expect(recent).toBeDisabled()
  await page.goto('/dev/')
  await page.getByRole('link', { name: '返回 MoDesk 工作台' }).click()
  await button(page, '开发连接').click()
  await recent.click()
  await expect(page).toHaveURL('/dev/')
})

test('组合页和编辑器适配深浅主题、手机与桌面，支持键盘操作', async ({ page }) => {
  await page.addInitScript({ content: axe.source })
  await page.goto('/')
  await expect(page.getByRole('article')).toHaveCount(4)
  await page.evaluate(() => document.fonts.ready)
  const check = async () => {
    const issues = await page.evaluate(async () => {
      const result = await window.axe.run({
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
      return result.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])
    })
    expect.soft(issues).toEqual([])
  }
  await check()
  await button(page, '切换主题').click()
  await check()
  await button(page, /^全部工具/).click()
  const overflow = () =>
    page
      .locator('html,main,header,article,dialog[open],.md-editor-scroll')
      .evaluateAll((elements) =>
        elements
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.tagName, el.className, el.scrollWidth, el.clientWidth]),
      )
  for (const w of [320, 375, 414, 640, 768, 900, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 800 })
    expect(await overflow(), w + 'px').toEqual([])
    await button(page, '自定义组合').click()
    const editor = page.getByRole('dialog')
    await button(editor, 'VectorDesk').click()
    await button(editor, 'CacheDesk').click()
    expect(await overflow(), w + 'px dialog').toEqual([])
    if (w === 320) await check()
    await page.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    await expect(button(page, '自定义组合')).toBeFocused()
  }
})

test('多标签页共享组合，保留各页选择并避免覆盖其他页面的修改', async ({ page, context }) => {
  const other = await context.newPage()
  await Promise.all([page.goto('/'), other.goto('/')])
  await button(other, /^系统工程/).click()
  await button(page, '自定义组合').click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('组合名称').fill('工程与开发')
  await button(editor, 'DataDesk').click()
  await button(editor, '保存组合').click()
  await expect(button(other, /^工程与开发/)).toBeVisible()
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('系统工程')
  await button(other, /^工程与开发/).click()
  await button(other, '编辑组合').click()
  await button(page, '编辑组合').click()
  await editor.getByLabel('组合名称').fill('数据工程')
  await button(editor, '保存组合').click()
  await expect(other.getByRole('alert')).toContainText('其他页面')
  await expect(button(other, '保存组合')).toBeDisabled()
  await expect(button(other, '删除组合')).toBeDisabled()
  await button(other, '关闭').click()
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('数据工程')
  await button(page, '编辑组合').click()
  await button(editor, '删除组合').click()
  await button(editor, '确认删除组合').click()
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('开发工具')
  await other.close()
})

test('无本地存储和 randomUUID 时仍可编辑并导出临时组合，长名称窄屏不溢出', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'randomUUID', { value: undefined })
    Storage.prototype.setItem = () => {
      throw Error('storage disabled')
    }
  })
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/')
  await button(page, '自定义组合').click()
  const editor = page.getByRole('dialog')
  const name = 'W'.repeat(32)
  await editor.getByLabel('组合名称').fill(name)
  await button(editor, 'DataDesk').click()
  await button(editor, '保存组合').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await expect(page.getByRole('status')).toContainText('无法保存组合')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toEqual(320)
  const download = page.waitForEvent('download')
  await button(page, '导出组合').click()
  expect((await download).suggestedFilename()).toBe('modesk-suite.json')
})

test('手机拦截新窗口时给出已验证的本机链接，刷新后失去权限会收回入口', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.addInitScript(() => {
    window.open = () => null
  })
  let active = true
  let calls = 0
  await page.route('**/api/modesk/status', (route) =>
    route.fulfill({
      json: active
        ? {
            mode: 'full',
            token: 'test-only',
            services: [{ id: 'data', port: 4312, state: 'ready' }],
          }
        : { mode: 'classroom', services: [] },
    }),
  )
  await page.route('**/api/modesk/open', (route) => {
    calls++
    return route.fulfill({ json: { url: 'http://127.0.0.1:4312/' } })
  })
  await page.goto('/')
  await button(page, '开发连接').click()
  await button(page, '打开本机 DataDesk').click()
  await button(page, '确认打开').click()
  const dialog = page.getByRole('dialog')
  await expect(open(dialog, 'DataDesk')).toHaveAttribute('href', 'http://127.0.0.1:4312/')
  await expect(open(dialog, 'DataDesk')).toHaveAttribute('rel', 'noopener noreferrer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const refresh = page.waitForResponse('**/api/modesk/status')
  await button(dialog, '关闭').click()
  await refresh
  active = false
  await button(page, '刷新状态').click()
  await expect(button(page, '开发连接')).toHaveCount(0)
  await expect(button(page, '打开本机 DataDesk')).toHaveCount(0)
  await expect(open(page, 'DataDesk')).toHaveAttribute('href', '/data/')
  expect(calls).toBe(1)
})
