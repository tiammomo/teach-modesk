// Measure the render path in an isolated browser, excluding network and startup.
// Usage: node scripts/benchmark-interactions.mjs [bin directory] [rounds]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium, expect } from '@playwright/test'
import { startFiles } from '../teach-shelldesk/test/ssh-file-fixture.mjs'

const bin = resolve(process.argv[2] || 'bin')
const rounds = Number(process.argv[3] ?? 3)
assert.ok(Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 20, '轮数应为 1 到 20 的整数')
const controller = new AbortController()
const { signal } = controller
let browser
function interrupt(name) {
  process.exitCode = name === 'SIGTERM' ? 143 : 130
  controller.abort()
  void browser?.close()
}

async function sample(name, prepare) {
  signal.throwIfAborted()
  const tool = name.toLowerCase()
  const exe = join(bin, 'teach-' + tool + (process.platform === 'win32' ? '.exe' : ''))
  const dir = await mkdtemp(join(tmpdir(), 'modesk-interactions-'))
  let child, closed, lines, timer, context, fixture
  function stop() {
    child?.stdin.end()
  }
  try {
    child = spawn(exe, ['-port', '0'], {
      cwd: dir,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'inherit'],
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: dir,
        TMP: dir,
        TMPDIR: dir,
        HOME: dir,
        USERPROFILE: dir,
        LOCALAPPDATA: dir,
        APPDATA: dir,
        XDG_DATA_HOME: dir,
        DESK_SUITE: '1',
        MODESK_MANAGED: '1',
      },
    })
    closed = new Promise((resolve) => child.once('close', resolve))
    signal.addEventListener('abort', stop, { once: true })
    lines = createInterface({ input: child.stdout })
    const origin = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', () => reject(Error(name + ' 提前退出')))
      timer = setTimeout(() => reject(Error(name + ' 启动超时')), 15000)
      lines.once('line', (line) => {
        const match = /^([A-Za-z]+)\s+(http:\/\/127\.0\.0\.1:(\d{1,5}))$/.exec(line)
        if (match?.[1] === name && Number(match[3]) > 0 && Number(match[3]) < 65536) resolve(match[2])
        else reject(Error(name + ' 未报告有效的本机地址'))
      })
    })
    clearTimeout(timer)
    signal.throwIfAborted()
    context = await browser.newContext({
      locale: 'zh-CN',
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
    })
    const errors = []
    context.on('weberror', (event) => errors.push(event.error().message))
    await context.route('**/*', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (
        url.origin === origin &&
        (url.pathname !== '/api/connect' || request.postDataJSON()?.engine === 'demo')
      )
        return route.continue()
      errors.push('已拦截非测试请求')
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    if (name === 'ShellDesk') fixture = await startFiles()
    const result = await prepare(page, origin, fixture)
    assert.deepEqual(errors, [])
    return result
  } finally {
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
    lines?.close()
    stop()
    const kill = setTimeout(() => child?.kill('SIGKILL'), 4000)
    try {
      await Promise.allSettled([closed, context?.close()])
    } finally {
      clearTimeout(kill)
      fixture?.close()
      await rm(dir, { recursive: true, force: true, maxRetries: 4 })
    }
  }
}

// Dispatch in the renderer and force a layout read on the next message.
// This avoids the nested setTimeout(0) clamp and excludes Playwright transport.
async function measure(page, name) {
  await page.evaluate(() => document.fonts.ready)
  const elapsed = await page.evaluate(async (kind) => {
    const channel = new MessageChannel()
    const turn = () =>
      new Promise((resolve) => {
        channel.port1.onmessage = () => resolve()
        channel.port2.postMessage(0)
      })
    const samples = []
    const grid = kind === 'DataDesk'
    const words = ['DEVICE', 'DEVICE-', 'DEVICE-1', 'DEV', 'device-1', 'DEVICE-10']
    const input = document.querySelector('input[aria-label="筛选结果"]')
    const update = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const button = document.querySelector(
      kind === 'ApiDesk' ? '[title="下一个匹配项"]' : '[title="下一匹配行 (Enter)"]',
    )
    const marker = grid
      ? '.db-grid tbody tr'
      : kind === 'ApiDesk'
        ? '.api-code mark.current'
        : '.log-body .current .ln'
    try {
      for (let i = 0; i < (grid ? 18 : 40); i++) {
        const start = performance.now()
        if (grid) {
          update.call(input, words[i % words.length])
          input.dispatchEvent(new Event('input', { bubbles: true }))
        } else button.click()
        await turn()
        document.querySelector(marker).getBoundingClientRect()
        if (i >= 4) samples.push(performance.now() - start)
      }
      return samples
    } finally {
      channel.port1.close()
      channel.port2.close()
    }
  }, name)
  assert.ok(elapsed.every((ms) => Number.isFinite(ms) && ms >= 0))
  return elapsed
}

async function ApiDesk(page, origin) {
  const body = 'ab '.repeat(600000)
  await page.route(origin + '/api/send', (route) =>
    route.fulfill({
      json: {
        status: 200,
        statusText: 'OK',
        bytes: body.length,
        ms: 1,
        ttfb: 1,
        headers: [],
        binary: false,
        body,
      },
    }),
  )
  await page.goto(origin)
  await page.locator('.api-code').waitFor()
  await page.getByLabel('查找响应内容').click()
  await page.getByLabel('查找响应正文').fill('ab')
  await expect(page.locator('.api-find')).toContainText('1 / 1000+')
  const elapsed = await measure(page, 'ApiDesk')
  await expect(page.locator('.api-find')).toContainText('41 / 1000+')
  await expect(page.locator('.api-code mark')).toHaveCount(1000)
  await expect(page.locator('.api-code mark').nth(40)).toHaveClass(/current/)
  return { elapsed, state: '41 / 1000+' }
}

async function DataDesk(page, origin) {
  // Every keyword keeps the first page identical, but searches all 50,000 cells.
  const columns = Array.from({ length: 100 }, (_, i) => 'column' + i)
  const rows = Array.from({ length: 500 }, (_, i) =>
    Array.from({ length: 100 }, (_, j) => (j === 99 ? 'DEVICE-10' + i : 'col-' + i + '-' + j)),
  )
  await page.route(origin + '/api/query', (route) => route.fulfill({ json: { columns, rows, ms: 1 } }))
  await page.goto(origin)
  await expect(page.locator('.db-count')).toHaveText('500')
  await page.getByLabel('每页行数').selectOption('100')
  const table = page.locator('.db-data-grid tbody tr')
  await expect(table).toHaveCount(100)
  const elapsed = await measure(page, 'DataDesk')
  await expect(page.getByLabel('筛选结果')).toHaveValue('DEVICE-10')
  await expect(page.locator('.db-pages [role="status"]')).toHaveText('匹配 500 / 500 行')
  await expect(table.last().locator('td').last()).toHaveText('DEVICE-1099')
  return { elapsed, state: '500 行，首屏 100 × 100' }
}

async function ShellDesk(page, origin, fixture) {
  fixture.records.set(
    'live.log',
    Buffer.from(
      Array.from({ length: 500 }, (_, i) => i + ' INFO device ' + i + ' request device up').join('\n'),
    ),
  )
  await page.goto(origin)
  await page.locator('.desk-tools').getByText('新建连接').click()
  const form = page.locator('dialog[open] form')
  await form.getByLabel('主机地址').fill('127.0.0.1')
  await form.getByLabel('端口').fill(String(fixture.port))
  await form.getByLabel('用户名').fill('demo')
  await form.getByPlaceholder('连接时输入').fill(fixture.password)
  await form.getByRole('button', { name: '连接', exact: true }).click()
  await page.getByRole('button', { name: '信任并连接', exact: true }).click()
  const pane = page.locator('.ssh-pane:visible')
  await expect(pane).toContainText('SSH 已连接')
  await pane.locator('.ssh-file-toggle').click()
  await pane.getByTitle('live.log', { exact: true }).click()
  await pane.getByTitle('打开日志阅读器', { exact: true }).click()
  await page.getByLabel('搜索日志').fill('device')
  await expect(page.locator('.log-body mark')).toHaveCount(1000)
  const elapsed = await measure(page, 'ShellDesk')
  await expect(page.locator('.log-body .current .ln')).toHaveText('41')
  await expect(page.locator('.log-body .line')).toHaveCount(500)
  return { elapsed, state: '第 41 / 500 行' }
}

process.once('SIGINT', interrupt)
process.once('SIGTERM', interrupt)
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    handleSIGINT: false,
    handleSIGTERM: false,
  })
  const results = {}
  for (const [name, prepare] of Object.entries({ ApiDesk, DataDesk, ShellDesk })) {
    const samples = []
    let state
    for (let i = 0; i < rounds; i++) {
      const run = await sample(name, prepare)
      state = run.state
      samples.push(...run.elapsed)
    }
    samples.sort((a, b) => a - b)
    const percentile = (p) => +samples[Math.ceil(p * samples.length) - 1].toFixed(2)
    results[name] = {
      rounds,
      count: samples.length,
      p50Ms: percentile(0.5),
      p90Ms: percentile(0.9),
      maxMs: percentile(1),
      verified: state,
    }
  }
  console.table(results)
} catch (error) {
  if (!signal.aborted) throw error
  console.error('已中断交互性能测试。')
} finally {
  await browser?.close()
  process.off('SIGINT', interrupt)
  process.off('SIGTERM', interrupt)
}
