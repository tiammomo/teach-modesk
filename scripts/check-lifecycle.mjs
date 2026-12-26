// Exercise the installed Web UI, including unload-time requests which may
// outlive the originating Playwright frame. No external database is needed.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(process.env.CLASSROOM_DIRECTORY || '.')
const { startClassroom } = await import(pathToFileURL(resolve(root, 'classroom.mjs')))
const rounds = Number(process.env.MODESK_CHURN_RUNS || 72)
assert.ok(Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 500)
const app = await startClassroom(0)
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'zh-CN' })
  const errors = []
  context.on('weberror', (error) => errors.push(error.error().message))
  const { data } = await fetch(app.origin + '/classroom.json').then((r) => r.json())
  const open = async (page, { pending = false } = {}) => {
    const response = page.waitForResponse((r) => r.url() === data + '/api/connect')
    await page.goto(app.origin + '/data/')
    const result = await response
    assert.equal(result.status(), 200, '无法创建新的 DataDesk 连接')
    const tool = page.frameLocator('iframe')
    if (pending) await tool.locator('html[data-connect-pending]').waitFor({ state: 'attached' })
    else await tool.locator('.db-grid tbody tr').first().waitFor()
    const { id } = await result.json()
    const token = await result.request().headerValue('x-desk-token')
    assert.ok(id && token)
    return async () => {
      const res = await context.request.post(data + '/api/query', {
        data: { id, sql: 'SELECT 17' },
        headers: { Origin: data, 'X-Desk-Token': token },
        timeout: 5000,
      })
      try {
        if (res.ok()) assert.deepEqual((await res.json()).rows, [[17]])
        return res.status()
      } finally {
        await res.dispose()
      }
    }
  }

  // Two tabs share the same browser session. Removing one must not evict the
  // other. Probe the old ID on the server instead of merely counting events.
  const stable = await context.newPage()
  const retained = await open(stable)
  const page = await context.newPage()
  const timings = []
  let previous
  for (let i = 0; i < rounds; i++) {
    const start = performance.now()
    const current = await open(page)
    timings.push(Math.round(performance.now() - start))
    if (previous) await expect.poll(previous, { message: '旧连接未回收，轮次 ' + i }).toBe(410)
    previous = current
  }
  await page.goto('about:blank')
  await expect.poll(previous, { message: '最后一个页面退出后仍保留连接' }).toBe(410)
  assert.equal(await retained(), 200, '另一页的独立连接失效')
  // The server has allocated the connection, but the app has not received
  // its ID yet. Hold only the app's body parser. Playwright independently
  // reads the actual response and probes the ID after pagehide.
  const interrupted = await context.newPage()
  await interrupted.addInitScript((endpoint) => {
    const parse = Response.prototype.json
    Response.prototype.json = async function () {
      if (this.url !== endpoint) return parse.call(this)
      // Consume the bytes so Chromium can expose the response to Playwright.
      await this.arrayBuffer()
      document.documentElement.setAttribute('data-connect-pending', '')
      return new Promise(() => {})
    }
  }, data + '/api/connect')
  const pending = await open(interrupted, { pending: true })
  await interrupted.goto('about:blank')
  await expect.poll(pending, { message: '页面在连接响应解析前退出后，服务端仍保留连接' }).toBe(410)
  assert.equal(await retained(), 200, '回收未解析的连接时误关了另一页')
  assert.deepEqual(errors, [])
  timings.sort((a, b) => a - b)
  const percentile = (p) => timings[Math.ceil(p * rounds) - 1]
  console.log('DataDesk', {
    opened: rounds,
    released: rounds,
    releasedBeforeParse: 1,
    retained: 1,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: timings.at(-1),
  })
} finally {
  await browser?.close()
  await app.close()
}
