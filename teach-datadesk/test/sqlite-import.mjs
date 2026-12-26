// Optional end-to-end test against a locally built, managed DataDesk. It
// creates two temporary databases and never accepts a user database path.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const defaultProgram = '../../bin/teach-datadesk' + (process.platform === 'win32' ? '.exe' : '')
const program = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL(defaultProgram, import.meta.url))
const dir = await mkdtemp(join(tmpdir(), 'modesk-import-'))
const source = join(dir, 'source.db')
const dest = join(dir, 'dest.db')
let app, browser, closed, timer

function database(path, action) {
  const db = new DatabaseSync(path)
  try {
    return action(db)
  } finally {
    db.close()
  }
}

try {
  database(source, (db) =>
    db.exec(
      "CREATE TABLE orders(code TEXT, city TEXT); INSERT INTO orders VALUES ('0001', '苏州'), ('0002', '上海, 南京');",
    ),
  )
  database(dest, (db) => db.exec('CREATE TABLE existing(i INTEGER); INSERT INTO existing VALUES(17)'))
  const original = await readFile(dest)
  app = spawn(program, ['-port', '0'], {
    cwd: dir,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...process.env,
      MODESK_MANAGED: '1',
      DESK_SUITE: '0',
      HOME: dir,
      USERPROFILE: dir,
      LOCALAPPDATA: dir,
      XDG_DATA_HOME: dir,
    },
  })
  closed = new Promise((resolve) => app.once('close', resolve))
  const origin = await new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Error('DataDesk 启动超时')), 12000)
    app.once('error', reject)
    app.once('close', () => reject(Error('DataDesk 提前退出')))
    createInterface({ input: app.stdout }).once('line', (line) => {
      const match = /^DataDesk\s+(http:\/\/127\.0\.0\.1:\d+)$/.exec(line)
      if (match) resolve(match[1])
      else reject(Error('未识别 DataDesk 地址'))
    })
  })
  clearTimeout(timer)
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto(origin)
  const path = page.getByLabel('本机数据库文件')
  const allow = page.getByRole('checkbox', { name: '允许本次连接从 CSV 新建表' })
  await path.fill(source)
  await expect(allow).not.toBeChecked()
  await page.getByRole('dialog').getByRole('button', { name: '连接数据库', exact: true }).click()
  await expect(page.locator('.cm-content')).toContainText('orders')
  await expect(page.getByRole('button', { name: '导入 CSV' })).toHaveCount(0)
  await page.locator('.db-go').click()
  await expect(page.locator('.db-grid')).toContainText('上海')
  const [download] = await Promise.all([page.waitForEvent('download'), click('导出 CSV')])
  const buffer = await readFile(await download.path())
  await click('新建连接')
  await path.fill(source)
  await allow.check()
  await path.fill(dest)
  await expect(allow).not.toBeChecked()
  await allow.check()
  await page.getByRole('dialog').getByRole('button', { name: '连接数据库', exact: true }).click()
  await expect(page.locator('.cm-content')).toContainText('existing')
  await click('导入 CSV')
  const dialog = page.locator('dialog.db-import')
  await dialog.getByLabel('CSV 文件').setInputFiles({ name: 'existing.csv', mimeType: 'text/csv', buffer })
  await click('预览数据')
  await expect(dialog.getByRole('alert')).toContainText('已存在')
  await dialog.getByLabel('新表名').fill('archived_orders')
  await click('预览数据')
  await expect(dialog.locator('tbody tr')).toHaveCount(2)
  await expect(dialog.locator('tbody')).toContainText('上海, 南京')
  assert.deepEqual(await readFile(dest), original)
  const commit = page.getByRole('button', { name: '确认导入并查看' })
  const confirm = dialog.getByLabel('输入新表名确认')
  await confirm.fill('incorrect')
  await expect(commit).toBeDisabled()
  await page.setViewportSize({ width: 360, height: 700 })
  assert.ok(await dialog.evaluate((el) => el.clientWidth >= el.scrollWidth))
  await confirm.fill('archived_orders')
  await commit.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('archived_orders')
  await expect(page.locator('.db-grid')).toContainText('0001')
  database(dest, (db) => {
    assert.deepEqual(
      db
        .prepare('SELECT code,city FROM archived_orders ORDER BY code')
        .all()
        .map((row) => [row.code, row.city]),
      [
        ['0001', '苏州'],
        ['0002', '上海, 南京'],
      ],
    )
    assert.equal(db.prepare('SELECT i FROM existing').get().i, 17)
  })
  assert.deepEqual(errors, [])
  console.log('已从只读源库导出 CSV，确认目标 SQLite 新表、中文内容和原表均符合预期。')
} finally {
  clearTimeout(timer)
  await browser?.close()
  if (app) {
    app.stdin.end()
    const kill = setTimeout(() => app.kill('SIGKILL'), 5000)
    await closed
    clearTimeout(kill)
  }
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
