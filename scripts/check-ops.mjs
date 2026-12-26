// Full-mode acceptance against temporary loopback fixtures. No user cluster,
// credentials, shared directory or installed model is used.
import { chromium, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const dir = await mkdtemp(join(tmpdir(), 'modesk-ops-'))
const calls = []
const reader = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1')
  calls.push(u.pathname)
  res.setHeader('content-type', 'application/json')
  if (u.pathname === '/v1/chat/completions') {
    let body = ''
    for await (const chunk of req) body += chunk
    if (!JSON.parse(body).messages[0].content.includes('fixture-503')) {
      res.writeHead(400)
      return res.end()
    }
    return res.end(JSON.stringify({ choices: [{ message: { content: '核对临时服务的上游超时' } }] }))
  }
  if (
    u.pathname === '/api/v1/namespaces/default/pods' &&
    req.headers.authorization === 'Bearer local-test-token'
  ) {
    return res.end(
      JSON.stringify({
        kind: 'PodList',
        items: [
          {
            metadata: { name: 'orders-1' },
            spec: {
              containers: [{ name: 'gateway', env: [{ name: 'secret', value: 'NOT_FOR_DISPLAY' }] }],
            },
            status: { phase: 'Running', containerStatuses: [{ ready: true, restartCount: 3 }] },
          },
        ],
      }),
    )
  }
  if (
    u.pathname === '/api/v1/namespaces/default/pods/orders-1/log' &&
    u.searchParams.get('container') === 'gateway'
  )
    return res.end('2026-12-01T01:02:03Z ERROR fixture-pod')
  if (u.pathname === '/loki/api/v1/query_range' && u.searchParams.get('query') === '{app="orders"}')
    return res.end(
      JSON.stringify({
        status: 'success',
        data: {
          resultType: 'streams',
          result: [
            { stream: { app: 'orders' }, values: [['1700000000000000000', 'ERROR fixture-503']] },
          ],
        },
      }),
    )
  res.writeHead(404)
  res.end()
})
reader.listen(0, '127.0.0.1')
await once(reader, 'listening')
const port = String(reader.address().port)
const cwd = resolve(process.env.MODESK_ROOT || '.')
const child = spawn(
  join(cwd, 'bin', process.platform === 'win32' ? 'MoDesk.exe' : 'MoDesk'),
  ['-no-open', '-port', '0'],
  {
    cwd,
    env: {
      ...process.env,
      HOME: dir,
      USERPROFILE: dir,
      LOCALAPPDATA: dir,
      XDG_DATA_HOME: dir,
      DESK_CPU_ONLY: '1',
      MODESK_TEAM_DIR: dir,
      MODESK_TEAM_ROLE: 'editor',
      DESK_LLM_GATEWAY_MODEL: 'loopback',
      DESK_LLM_GATEWAY_PORT: port,
      DESK_LLM_GATEWAY_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
let browser
const closed = once(child, 'close')
try {
  const origin = await new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).on('line', (s) => {
      const m = s.match(/^MoDesk\s+(http:\/\/127\.0\.0\.1:\d+)/)
      if (m) resolve(m[1])
    })
    setTimeout(() => reject(Error('启动超时')), 16000).unref()
  })
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const page = await browser.newPage({ viewport: { width: 1366, height: 880 }, locale: 'zh-CN' })
  page.setDefaultTimeout(8500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const label = (name) => page.getByLabel(name, { exact: true })
  const shot = async (name) => {
    if (process.env.MODESK_SHOTS) {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: join(process.env.MODESK_SHOTS, name + '.png'), fullPage: true })
    }
  }
  await page.goto(origin)
  await page.getByRole('link', { name: '运维与协作' }).waitFor()
  await shot('home')
  await page.getByRole('link', { name: '运维与协作' }).click()
  await label('端口').fill(port)
  await label('Bearer Token').fill('local-test-token')
  await button('加密保存').click()
  await label('项目或配置名').fill('测试组合')
  await label('解锁口令').fill('demo-only-unlock-phrase')
  await label('确认口令').fill('demo-only-unlock-phrase')
  await button('保存配置').click()
  await expect(page.getByText('已加密保存')).toBeVisible()
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify(localStorage)),
    /local-test-token|demo-only-unlock-phrase/,
  )
  await page.reload()
  await button('连接配置').click()
  await label('解锁口令').fill('demo-only-unlock-phrase')
  await button('解锁并回填').click()
  await expect(label('Bearer Token')).toHaveValue('local-test-token')
  assert.deepEqual(calls, [])
  await button('查询 Pod').click()
  await button('查看日志 · gateway').waitFor()
  await expect(page.locator('body')).not.toContainText('NOT_FOR_DISPLAY')
  await shot('kube')
  await button('查看日志 · gateway').click()
  await expect(page.locator('pre')).toContainText('fixture-pod')
  await label('主机').fill('localhost')
  await expect(label('Bearer Token')).toHaveValue('')
  await button('Loki 日志').click()
  await label('端口').fill(port)
  await label('标签值').fill('orders')
  await button('查询日志').click()
  await expect(page.locator('pre')).toContainText('fixture-503')
  await shot('loki')
  await page.setViewportSize({ width: 360, height: 860 })
  await shot('mobile')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('排障分析').click()
  await page.getByRole('combobox', { name: '本机模型' }).selectOption('gateway')
  assert.equal(calls.length, 3)
  await expect(button('开始分析')).toBeDisabled()
  await page.getByRole('checkbox').check()
  await button('开始分析').click()
  await expect(page.locator('.ops-answer')).toContainText('上游超时', { timeout: 18000 })
  await page.evaluate(() =>
    localStorage.setItem(
      'modesk.suites.v1',
      JSON.stringify({
        mine: [{ id: 'user-' + crypto.randomUUID(), name: '订单联查', list: ['api', 'log'] }],
      }),
    ),
  )
  await button('团队组合').click()
  await page.getByRole('combobox', { name: '我的组合' }).selectOption({ label: '订单联查' })
  await button('发布组合快照').click()
  await button('添加到我的组合').waitFor()
  await page.evaluate(() => localStorage.removeItem('modesk.suites.v1'))
  await button('添加到我的组合').click()
  await expect(page.getByRole('status')).toContainText('已添加')
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem('modesk.suites.v1')).mine[0].name),
    '订单联查',
  )
  await button('本地扩展').click()
  await button('安装').first().click()
  await label('输入').fill(' a\nb\nb\n\n')
  await button('在本地运行').click()
  await expect(page.getByRole('textbox', { name: '输出' })).toHaveValue('a\nb')
  await button('操作记录').click()
  await expect(page.locator('.ops-card')).toContainText('发布 · 团队组合')
  await expect(page.locator('.ops-card')).not.toContainText('local-test-token')
  assert.deepEqual(errors, [])
  console.log('✓ Kubernetes、Loki、加密配置、显式模型请求、团队快照、扩展、操作记录和移动端通过')
} finally {
  await browser?.close()
  if (child.exitCode == null) child.kill('SIGTERM')
  await closed
  reader.close()
  reader.closeAllConnections()
  await rm(dir, { recursive: true, force: true, maxRetries: 5 })
}
