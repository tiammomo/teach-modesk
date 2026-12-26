import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtemp, readFile, readdir, rm, stat, writeFile, access, open, mkdir } from 'node:fs/promises'
import { resolve, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
const require = createRequire(resolve('teach-shelldesk/package.json'))
const { chromium, expect } = require('@playwright/test')
const ssh2 = require('ssh2')
// Local Linux integration fixture. The browser uses a private file handle
// instead of the OS picker. No external host, user password or key is used.
const size = Number(process.argv[2] ?? 16)
assert.ok(process.platform === 'linux', '此项复测需要 Linux 和 OpenSSH sftp-server。')
assert.ok(
  Number.isInteger(size) && size >= 16 && size <= 1024 && size % 8 === 0,
  '请指定 16 到 1024 之间的 8 的倍数，单位 MiB。',
)
const server = process.env.SFTP_SERVER || '/usr/lib/openssh/sftp-server'
const program = resolve(process.env.MODESK_ROOT || '.', 'bin/teach-shelldesk')
assert.ok(isAbsolute(server))
await access(program, 1)
await access(server, 1)
const dir = await mkdtemp(resolve(tmpdir(), 'modesk-transfer-'))
const home = resolve(dir, 'target'),
  source = resolve(dir, 'source'),
  audit = resolve(dir, 'audit')
let browser, app, ssh, monitor
const clients = new Set()
const errors = []
const password = randomUUID()
let events
const filename = '临时 example.bin'
try {
  for (const d of [home, source, audit]) await mkdir(d, { mode: 0o700 })
  const policy = resolve(source, 'members.json')
  await writeFile(
    policy,
    JSON.stringify({
      version: 1,
      members: [{ id: String(process.getuid()), name: 'testuser', role: 'operator' }],
    }),
  )
  ssh = new ssh2.Server({ hostKeys: [ssh2.utils.generateKeyPairSync('ed25519').private] }, (client) => {
    clients.add(client)
    client.once('close', () => clients.delete(client))
    client.on('error', () => {})
    client.setNoDelay(true)
    client.on('authentication', (ctx) => {
      if (ctx.method === 'password' && ctx.password === password && ctx.username === 'fixture') ctx.accept()
      else ctx.reject(['password'])
    })
    client.on('session', (allow) => {
      const session = allow()
      session.on('pty', (ack) => ack())
      session.on('shell', (ack) => {
        const ch = ack()
        ch.on('data', (d) => ch.write(d))
      })
      session.on('subsystem', (ack, nack, info) => {
        if (info.name !== 'sftp') return nack()
        const ch = ack()
        const sftp = spawn(server, ['-d', home], {
          cwd: home,
          env: { HOME: home },
          stdio: ['pipe', 'pipe', 'inherit'],
        })
        sftp.stdin.on('error', () => {})
        ch.on('error', () => {})
        ch.on('close', () => sftp.kill('SIGTERM'))
        ch.pipe(sftp.stdin)
        sftp.stdout.pipe(ch)
      })
    })
  })
  ssh.listen(0, '127.0.0.1')
  await once(ssh, 'listening')
  app = spawn(program, ['-port', '0'], {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home, MODESK_AUDIT_DIR: audit, MODESK_POLICY_FILE: policy },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const ready = await new Promise((resolve, reject) => {
    app.once('error', reject)
    createInterface({ input: app.stdout }).on('line', (s) => {
      const origin = s.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (origin) resolve(origin)
    })
    setTimeout(() => reject(Error('timeout')), 10000).unref()
  })
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const root = await navigator.storage.getDirectory()
      const handle = await root.getFileHandle(suggestedName, { create: true })
      window.savedHandle = handle
      return handle
    }
  })
  await page.goto(ready)
  await page.locator('.desk-tools').getByText('新建连接').click()
  const form = page.locator('dialog[open] form')
  await form.getByLabel('主机地址', { exact: true }).fill('127.0.0.1')
  await form.getByLabel('端口', { exact: true }).fill(String(ssh.address().port))
  await form.getByLabel('用户名', { exact: true }).fill('fixture')
  await form.getByPlaceholder('连接时输入').fill(password)
  await form.getByRole('button', { name: '连接', exact: true }).click()
  await page.getByRole('button', { name: '信任并连接' }).click()
  const pane = page.locator('.ssh-pane:visible')
  await expect(pane).toContainText('SSH 已连接')
  await pane.locator('.ssh-file-toggle').click()
  const files = pane.locator('.ssh-files')
  await expect(files.getByTitle('上传新文件到当前目录')).toBeEnabled()
  const expected = []
  const chunkSize = 8 * 1024 * 1024

  const input = await open(resolve(source, filename), 'wx')
  try {
    for (let i = 0; i < size / 8; i++) {
      const block = randomBytes(chunkSize)
      await input.writeFile(block)
      expected.push(createHash('sha256').update(block).digest('hex'))
    }
  } finally {
    await input.close()
  }
  async function verify() {
    const output = await open(resolve(home, filename), 'r')
    try {
      const buf = Buffer.alloc(chunkSize)
      assert.equal((await output.stat()).size, size * 1024 ** 2)
      for (let i = 0; i < size / 8; i++) {
        const { bytesRead } = await output.read(buf)
        assert.equal(bytesRead, chunkSize)
        assert.equal(createHash('sha256').update(buf).digest('hex'), expected[i])
      }
    } finally {
      await output.close()
    }
  }
  console.log('已生成临时测试数据', size, 'MiB')
  let peak = 0
  monitor = setInterval(async () => {
    try {
      const rss = Number((await readFile('/proc/' + app.pid + '/status', 'utf8')).match(/VmRSS:\s+(\d+)/)[1])
      peak = Math.max(peak, rss)
    } catch {}
  }, 250)
  monitor.unref()
  const choose = async (buffer) =>
    files
      .getByLabel('选择上传文件')
      .setInputFiles({ name: filename, mimeType: 'application/octet-stream', buffer })
  const send = async () => files.getByRole('button', { name: '确认上传' }).click()

  await files.getByLabel('选择上传文件').setInputFiles(resolve(source, filename))
  await expect(files.getByRole('dialog')).toContainText(filename)
  const begin = performance.now()
  await send()
  await expect(files.getByText('已上传 ' + filename)).toBeVisible({ timeout: 270000 })
  const up = performance.now()
  console.log('Uploaded, verifying disk', up - begin)
  await verify()
  console.log('Verified upload, peak ShellDesk RSS KiB', peak)
  assert.equal((await stat(resolve(home, filename))).mode & 0o777, 0o600)
  assert.deepEqual(await readdir(home), [filename])
  const startDownload = performance.now()
  await files.getByTitle('下载 ' + filename, { exact: true }).click()
  await expect(files.getByText('已保存 ' + filename)).toBeVisible({ timeout: 270000 })
  const down = performance.now()
  const result = await page.evaluate(async (chunkSize) => {
    const f = await window.savedHandle.getFile()
    const hashes = []
    for (let offset = 0; offset < f.size; offset += chunkSize) {
      const data = await f.slice(offset, offset + chunkSize).arrayBuffer()
      const digest = await crypto.subtle.digest('SHA-256', data)
      hashes.push(
        Array.from(new Uint8Array(digest))
          .map((x) => x.toString(16).padStart(2, '0'))
          .join(''),
      )
    }
    return hashes
  }, chunkSize)
  assert.deepEqual(result, expected)
  await choose(Buffer.alloc(17, 42))
  await send()
  await expect(files.getByRole('alert')).toContainText('同名')
  await verify()
  console.log('Peak ShellDesk process RSS KiB', peak)
  assert.deepEqual(await readdir(home), [filename])
  assert.deepEqual(errors, [])
  console.log('已验证分块内容、同名拒绝、临时文件清理和文件权限', {
    sizeMiB: size,
    upMs: Math.round(up - begin),
    downMs: Math.round(down - startDownload),
    peakShellRSSKiB: peak,
  })
} finally {
  clearInterval(monitor)
  try {
    await browser?.close()
  } finally {
    try {
      ssh?.close()
      for (const client of clients) client.end()
      if (app?.pid && app.exitCode === null && app.signalCode === null) {
        const exited = once(app, 'exit')
        app.kill('SIGTERM')
        await exited
      }
      events = (
        await Promise.all((await readdir(audit)).map((n) => readFile(resolve(audit, n), 'utf8')))
      ).join('')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
}
const parsed = events
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
console.log(
  'policy/audit',
  parsed.map(({ action, status }) => action + '/' + status),
)
assert(![password, filename, home, '127.0.0.1', 'fixture'].some((s) => events.includes(s)))
assert.equal(parsed.filter((r) => r.action === 'shell.upload').length, 4)
assert.equal(parsed.filter((r) => r.action === 'shell.download').length, 2)
assert.equal(parsed.filter((r) => r.action === 'shell.connect').length, 2)
assert(parsed.every((r) => r.actor === 'testuser' && r.role === 'operator'))
