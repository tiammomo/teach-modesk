// Check a complete lesson against the embedded MoDesk apps. The three Go services
// own separate sessions, and the browser starts with an empty profile.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import { chromium } from '@playwright/test'

// Each run owns three new loopback ports. Even a manually started tour must
// never reuse a running user's workbench, browser profile or API session.
const links = [4311, 4312, 4313].map((port) => 'http://127.0.0.1:' + port)
const servers = []
const controller = new AbortController()
let browser
function interrupt() {
  controller.abort()
  void browser?.close()
}

async function start(name) {
  controller.signal.throwIfAborted()
  const repo = 'teach-' + name
  const binary = fileURLToPath(
    new URL('../bin/' + repo + (process.platform === 'win32' ? '.exe' : ''), import.meta.url),
  )
  const child = spawn(binary, ['-port', '0'], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMPDIR: process.env.TMPDIR,
      MODESK_MANAGED: '1',
      DESK_SUITE: '1',
    },
  })
  const closed = new Promise((resolve) => child.once('close', resolve))
  const stop = () => child.stdin.end()
  controller.signal.addEventListener('abort', stop, { once: true })
  async function close() {
    controller.signal.removeEventListener('abort', stop)
    stop()
    const timer = setTimeout(() => child.kill('SIGKILL'), 4000)
    await closed
    clearTimeout(timer)
  }
  const lines = createInterface({ input: child.stdout })
  let timer
  try {
    const origin = await new Promise((resolve, reject) => {
      const fail = () => reject(new Error(repo + ' 无法在临时端口启动，请检查构建版本。'))
      child.once('error', fail)
      child.once('close', fail)
      timer = setTimeout(fail, 15000)
      lines.once('line', (text) => {
        const match = /^([A-Za-z]+)\s+(http:\/\/127\.0\.0\.1:(\d{1,5}))$/.exec(text)
        if (match?.[1].toLowerCase() === name && +match[3] > 0 && +match[3] <= 65535) resolve(match[2])
        else fail()
      })
    })
    return { origin, close }
  } catch (err) {
    await close()
    throw err
  } finally {
    clearTimeout(timer)
    lines.close()
    child.stdout.resume()
  }
}

process.once('SIGINT', interrupt)
process.once('SIGTERM', interrupt)
try {
  for (const name of ['apidesk', 'datadesk', 'shelldesk']) servers.push(await start(name))
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    handleSIGINT: false,
    handleSIGTERM: false,
  })
  controller.signal.throwIfAborted()
  const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block' })
  context.setDefaultTimeout(15000)
  await context.addInitScript({ content: axe.source })
  const problems = []
  context.on('weberror', (event) => problems.push(event.error().message))
  const allowed = new Set(servers.map((server) => server.origin))
  // A local gateway can itself dial an external target. Permit only synthetic
  // requests here, even if a future UI change alters a default connection.
  function demoRequest(request, url) {
    if (!url.pathname.startsWith('/api/')) return request.method() === 'GET'
    if (request.method() !== 'POST') return false
    if (url.pathname === '/api/desk/status') return true
    if (url.origin === servers[0].origin && url.pathname === '/api/send') {
      const { method, url: target } = request.postDataJSON()
      return method === 'GET' && target.startsWith(url.origin + '/demo/v1/orders')
    }
    if (url.origin !== servers[1].origin) return false
    if (url.pathname === '/api/connect') return request.postDataJSON().engine === 'demo'
    return ['/api/query', '/api/schema', '/api/disconnect'].includes(url.pathname)
  }
  await context.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (allowed.has(url.origin)) {
      if (demoRequest(request, url)) return route.continue()
      problems.push('非演示请求已拦截 ' + url.pathname)
      return route.abort()
    }
    // Intercept lesson links inside the test browser only.
    // Existing workspaces on the publicized ports must receive no requests.
    const index = links.indexOf(url.origin)
    if (index >= 0 && request.isNavigationRequest() && url.pathname === '/' && !url.search) {
      return route.fulfill({
        status: 302,
        headers: { location: servers[index].origin + '/#example-order' },
      })
    }
    problems.push('Unexpected network destination')
    return route.abort()
  })
  await context.routeWebSocket('**/*', (socket) => {
    problems.push('Unexpected WebSocket')
    return socket.close()
  })
  const original = await context.newPage()
  await original.goto(servers[0].origin)
  await original.locator('.api-response').getByText('completed', { exact: false }).first().waitFor()
  await original.getByRole('button', { name: '切换工具' }).click()
  async function step(from, name, index) {
    const link = from.getByRole('link', { name, exact: true })
    assert.equal(await link.getAttribute('href'), links[index] + '/#example-order')
    const [page] = await Promise.all([context.waitForEvent('page'), link.click()])
    await page.waitForURL(servers[index].origin + '/#example-order')
    const current = page.locator('.example-nav [aria-current]')
    await current.waitFor()
    assert.equal(await current.textContent(), name)
    assert.equal(await page.evaluate(() => window.opener), null)
    return page
  }
  const api = await step(original, '接口', 0)
  const response = api.locator('.api-response')
  const order = 'MO20261208108'
  await response.getByText(order, { exact: false }).first().waitFor()
  for (const value of ['completed', '599', '杭州'])
    assert.ok((await response.textContent()).includes(value), value)
  const db = await step(api, 'SQL', 1)
  const row = db.locator('.db-grid tbody tr')
  await row.first().waitFor()
  assert.equal(await row.count(), 1)
  for (const value of [order, '林知夏', '杭州', '599', '已完成'])
    assert.ok((await row.textContent()).includes(value), value)
  const shell = await step(db, '日志', 2)
  const log = shell.locator('.sf-preview pre')
  await log.waitFor()
  assert.ok((await log.textContent()).includes('/orders/' + order + ' 200'))
  assert.match(await log.textContent(), /unknown 404/)
  // All three reviews operate on state which the lesson already loaded.
  // The only permitted traffic here is local assets and service heartbeats.
  const unexpected = []
  context.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/') && !pathname.endsWith('/desk/status')) unexpected.push(pathname)
  })
  async function audit(page, panel) {
    const original = page.viewportSize()
    for (const [width, height, colorScheme] of [
      [1440, 900, 'light'],
      [320, 680, 'dark'],
    ]) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await page.locator('html[data-theme="' + colorScheme + '"]').waitFor({ state: 'attached' })
      const issues = await panel.evaluate(async (element) => {
        await document.fonts.ready
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        )
        const report = await window.axe.run({
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
        const problems = report.violations.map(({ id, nodes }) => ({
          id,
          targets: nodes.slice(0, 4).map((n) => n.target),
        }))
        if (element.scrollWidth > element.clientWidth + 1) problems.push('panel overflow')
        return problems
      })
      assert.deepEqual(issues, [], panel.toString() + ' ' + width + 'px ' + JSON.stringify(issues))
    }
    await page.setViewportSize(original)
    await page.emulateMedia({ colorScheme: 'light' })
  }
  async function checkTable(page, source) {
    const viewer = page.getByRole('dialog', { name: '数据查看器' })
    if (source) {
      await page.getByRole('button', { name: '数据查看器', exact: true }).click()
      await viewer.getByRole('button', { name: source }).click()
    }
    await viewer.getByLabel('搜索可见列').fill(order)
    const rows = viewer.locator('tbody tr')
    await rows.first().waitFor()
    assert.equal(await rows.count(), 1)
    assert.ok((await rows.textContent()).includes(order))
    await audit(page, viewer)
    await viewer.getByTitle('清空数据').click()
    await viewer.getByTitle('关闭数据查看器').click()
  }
  await checkTable(api, '取当前响应')
  await api.getByRole('button', { name: '导入接口文档' }).click()
  const docs = api.getByRole('dialog', { name: '导入接口文档' })
  await docs.getByRole('button', { name: /Postman 示例/ }).click()
  await docs.getByLabel('搜索文档接口').fill(order)
  const request = docs.locator('.entry button')
  await request.first().waitFor()
  assert.equal(await request.count(), 1)
  await request.click()
  assert.ok((await docs.locator('.details .endpoint').textContent()).includes(order))
  await audit(api, docs)
  await docs.getByLabel('关闭文档导入').click()
  await checkTable(db, '取当前内容')
  await db.getByRole('button', { name: '表关系图' }).click()
  const graph = db.getByRole('dialog', { name: '表关系图' })
  await graph.locator('.relationship').filter({ hasText: 'customers' }).locator('.inspect').click()
  assert.match(await graph.locator('.draft pre').textContent(), /JOIN.*customers[\s\S]+customer_id/)
  await audit(db, graph)
  await graph.getByTitle('关闭关系图').click()
  await shell.getByTitle('打开日志阅读器').click()
  await shell.getByLabel('搜索日志').fill(order)
  await audit(shell, shell.locator('.sf-log'))
  await shell.getByTitle('在数据查看器中打开匹配行').click()
  await checkTable(shell)
  assert.deepEqual(unexpected, [])
  for (const page of [api, db, shell]) {
    await page.setViewportSize({ width: 320, height: 680 })
    for (const selector of ['.example-nav', '.desk-head']) {
      assert.ok(
        await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        selector + ' overflow ' + page.url(),
      )
    }
    await page.getByTitle('关闭联查导航').click()
    assert.equal(new URL(page.url()).hash, '')
    assert.equal(await page.locator('.example-nav').count(), 0)
  }
  assert.equal(original.url(), servers[0].origin + '/')
  assert.equal(await original.locator('.example-nav').count(), 0)
  assert.deepEqual(problems, [])
  console.log('✓ 示例订单联查通过 · 文档预览 → 关系图 → 日志检索 → 核对三端数据 · 12 项界面检查')
} finally {
  try {
    await Promise.all([browser?.close(), ...servers.map((server) => server.close())])
  } finally {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}
