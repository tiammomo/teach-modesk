// Exercise actual binaries and browser permissions. Only a dedicated local
// Docker CLI fixture is on PATH. No user engine, repository or policy is used.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { spawn } from 'node:child_process'

if (process.platform === 'win32') {
  console.log('需要 POSIX 环境运行临时 CLI 测试。')
  process.exit(0)
}
const dir = await mkdtemp(join(tmpdir(), 'modesk-access-'))
const root = resolve(process.env.MODESK_ROOT || '.')
const policy = join(dir, 'policy.json'),
  audit = join(dir, 'audit'),
  team = join(dir, 'team')
const errors = []
let browser
const shots = process.env.MODESK_SHOTS
async function shot(page, name) {
  if (!shots) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(shots, name + '.png'), fullPage: true })
}
async function run(role, test) {
  await writeFile(
    policy,
    JSON.stringify({ version: 1, members: [{ id: String(process.getuid()), name: 'ops-' + role, role }] }),
  )
  const child = spawn(join(root, 'bin', 'MoDesk'), ['-port', '0', '-no-open'], {
    cwd: root,
    env: {
      PATH: dir,
      HOME: dir,
      MODESK_POLICY_FILE: policy,
      MODESK_AUDIT_DIR: audit,
      MODESK_DOCKER_CONTROL: '1',
      MODESK_TEAM_ROLE: 'editor',
      MODESK_TEAM_DIR: team,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(child, 'close')
  const page = await browser.newPage({ viewport: { width: 1330, height: 865 }, locale: 'zh-CN' })
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    const url = await new Promise((resolve, reject) => {
      createInterface({ input: child.stdout }).on('line', (s) => {
        const match = s.match(/^MoDesk\s+(http:\/\/127.0.0.1:\d+)/)
        if (match) resolve(match[1])
      })
      setTimeout(() => reject(Error('启动超时')), 14000).unref()
    })
    await page.goto(url + '/ops/#access')
    await expect(page.locator('.access-member')).toContainText('ops-' + role)
    const post = async (route, body) =>
      page.evaluate(
        async ({ route, body }) => {
          const { token } = await fetch('/api/modesk/status').then((r) => r.json())
          const result = await fetch('/api/modesk/' + route, {
            method: 'POST',
            headers: { 'X-MoDesk-Token': token, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
          return { status: result.status, data: await result.json() }
        },
        { route, body },
      )
    await test(page, post)
  } finally {
    await page.close()
    if (child.exitCode === null) child.kill('SIGINT')
    await closed
  }
}
try {
  await mkdir(audit)
  await mkdir(team)
  await symlink(process.execPath, join(dir, 'node'))
  await writeFile(
    join(dir, 'docker'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const args=process.argv.slice(4)
const row=(...cols)=>console.log(cols.map(c=>JSON.stringify(c)).join('\\t'))
if(args[0]==='ps'){
 const selected=args.join(' ').includes('compose.oneoff')
 const state=fs.existsSync(process.env.HOME+'/changed')?'running':'exited'
 for(const [i,s] of ['gateway','gateway','db','job'].entries()){
  const name=s+'-'+(i+1),id=String(i+1).repeat(64)
  if(selected)row(id,name,state,'orders',s,i===3?'True':'False')
  else row(id,name,state,state==='running'?'Up':'Exited (0)','example:v1','','orders',s)
 }
}else if(args[0]==='container'){
 if(JSON.stringify(args)!==JSON.stringify(['container','start','1'.repeat(64),'2'.repeat(64)]))process.exit(1)
 fs.writeFileSync(process.env.HOME+'/changed','ok',{flag:'wx'})
}else if(args[0]!=='image')process.exit(1)
`,
    { mode: 0o700 },
  )
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const publish = { action: 'publish', suite: { name: 'test-redaction-only', list: ['api', 'data'] } }
  await run('viewer', async (page, post) => {
    assert.equal((await post('query/team', publish)).status, 403)
    assert.equal((await post('query/access', { role: 'admin' })).status, 400)
    assert.deepEqual((await post('query/access', {})).data.items, [])
    const { data } = await post('open', { id: 'dock' })
    await page.goto(data.url)
    const denial = await page.evaluate(async () => {
      const token = document.querySelector('meta[name="desk-token"]').content
      const call = async (path, body) =>
        fetch('/api/docker/' + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Desk-Token': token },
          body: JSON.stringify(body),
        })
      return [
        (await (await call('list', {})).json()).control,
        (await call('compose/preview', { service: '', project: 'orders', action: 'start' })).status,
        (await call('control', { confirm: true })).status,
      ]
    })
    assert.deepEqual(denial, [false, 403, 403])
  })
  await run('admin', async (page, post) => {
    assert.equal((await post('query/team', publish)).status, 200)
    const { data } = await post('open', { id: 'dock' })
    const home = page.url()
    await page.goto(data.url)
    const btn = (name) => page.getByRole('button', { name, exact: true })
    await btn('确认连接').click()
    await page.locator('button.tab').filter({ hasText: 'Compose' }).click()
    await page.locator('button.project-row').filter({ hasText: 'orders' }).click()
    await page.getByLabel('筛选 Compose 服务').selectOption('gateway')
    await btn('批量管理').click()
    await btn('预览受影响容器').click()
    await expect(page.locator('.compose-members>div')).toHaveCount(2)
    await expect(btn('确认启动')).toBeDisabled()
    await shot(page, 'compose')
    await page.setViewportSize({ width: 360, height: 820 })
    assert.ok(await page.locator('.compose-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.locator('.compose-dialog input').fill('orders')
    await btn('确认启动').click()
    await expect(page.locator('.compose-dialog')).not.toBeVisible()
    assert.equal(await readFile(join(dir, 'changed'), 'utf8'), 'ok')
    await page.goto(home)
    await expect(page.locator('.access-scroll')).toContainText('执行 Compose 操作')
    await expect(page.locator('.access-scroll')).toContainText('ops-viewer')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await shot(page, 'access-mobile')
    await page.setViewportSize({ width: 1360, height: 900 })
    await shot(page, 'access')
    await page.getByRole('combobox', { name: '状态' }).selectOption('errors')
    await expect(page.locator('.access-entry')).toHaveCount(3)
    const ready = page.waitForEvent('download')
    await btn('导出本页 JSONL').click()
    const file = await ready
    const entries = (await readFile(await file.path(), 'utf8'))
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s))
    assert.ok(entries.length === 3 && entries.every((e) => e.status === 403))
    await file.delete()
  })
  for (const name of await readdir(audit)) {
    const text = await readFile(join(audit, name), 'utf8')
    assert.doesNotMatch(text, /test-redaction-only|orders|gateway|ticket|localhost|127\.0\.0\.1|password/)
  }
  assert.deepEqual(errors, [])
  console.log('✓ 系统成员权限、工具端拒绝、跨重启审计、Compose 范围、二次确认、导出和移动端通过')
} finally {
  await browser?.close()
  await rm(dir, { recursive: true, force: true })
}
