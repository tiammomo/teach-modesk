// Run entirely against two temporary worktrees and one local bare repository.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, realpath, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const defaultProgram = '../../bin/teach-gitdesk' + (process.platform === 'win32' ? '.exe' : '')
const program = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL(defaultProgram, import.meta.url))
const root = await realpath(await mkdtemp(join(tmpdir(), 'modesk-sync-')))
const cwd = join(root, 'checkout')
const other = join(root, 'peer')
const remote = join(root, 'upstream.git')
const file = join(cwd, 'delta.txt')
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  HOME: root,
  USERPROFILE: root,
  LOCALAPPDATA: root,
  TEMP: root,
  TMP: root,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_ALLOW_PROTOCOL: 'file',
  GIT_TERMINAL_PROMPT: '0',
}
const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trimEnd()
let app, browser, closed, timer
try {
  await mkdir(cwd)
  git('init', '-q', '--initial-branch=main')
  git('config', 'core.autocrlf', 'false')
  git('config', 'user.name', 'Local')
  git('config', 'user.email', 'local@example.invalid')
  await writeFile(file, 'start\n')
  git('add', 'delta.txt')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  git('init', '-q', '--bare', '--template=', '--initial-branch=main', remote)
  git('remote', 'add', 'origin', remote)
  git('push', '-q', remote, 'main')
  git('clone', '-q', remote, other)
  git('-C', other, 'config', 'user.name', 'Peer')
  git('-C', other, 'config', 'user.email', 'peer@example.invalid')
  await writeFile(join(other, 'delta.txt'), 'peer\n')
  git('-C', other, 'commit', '-qam', 'from peer')
  git('-C', other, 'push', '-q', 'origin', 'main')
  const received = git('-C', other, 'rev-parse', 'HEAD')
  app = spawn(program, ['-port', '0'], {
    cwd,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...env,
      MODESK_MANAGED: '1',
      DESK_SUITE: '0',
      GITDESK_ALLOW_STAGE: '1',
      GITDESK_REMOTE_REPO: cwd,
      GITDESK_REMOTE_URL: remote,
    },
  })
  closed = new Promise((resolve) => app.once('close', resolve))
  const origin = await new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Error('GitDesk 启动超时')), 12000)
    app.once('error', reject)
    app.once('close', () => reject(Error('GitDesk 提前退出')))
    createInterface({ input: app.stdout }).once('line', (line) => {
      const match = /^GitDesk\s+(http:\/\/127\.0\.0\.1:\d+)$/.exec(line)
      if (match) resolve(match[1])
      else reject(Error('未识别 GitDesk 地址'))
    })
  })
  clearTimeout(timer)
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1400, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto(origin)
  await page.getByLabel('仓库根目录的绝对路径').fill(cwd)
  await click('只读打开')
  await click('远程协作')
  const modal = page.locator('dialog.git-remote')
  const btn = (name) => page.getByRole('button', { name, exact: true })
  await expect(btn('预览快进')).toBeDisabled()
  await click('预览获取')
  await expect(modal).toContainText(received.slice(0, 10))
  await click('确认获取')
  await expect(btn('预览快进')).toBeEnabled()
  assert.equal(git('rev-parse', 'origin/main'), received)
  assert.equal(git('rev-parse', 'HEAD'), base)
  await click('预览快进')
  await expect(modal).toContainText('delta.txt')
  await click('确认快进')
  await expect(modal).toHaveCount(0)
  assert.equal(git('rev-parse', 'HEAD'), received)
  assert.equal(await readFile(file, 'utf8'), 'peer\n')
  await writeFile(file, 'local\n')
  git('commit', '-qam', 'from local')
  const published = git('rev-parse', 'HEAD')
  await click('打开仓库')
  await page.getByLabel('仓库根目录的绝对路径').fill(cwd)
  await click('只读打开')
  await expect(page.locator('body')).toContainText('from local')
  await page.setViewportSize({ width: 360, height: 700 })
  await click('远程协作')
  await click('预览推送')
  await expect(modal).toContainText('delta.txt')
  await expect(btn('确认推送')).toBeDisabled()
  await page.getByLabel('确认推送分支名').fill('main')
  assert.equal(git('--git-dir', remote, 'rev-parse', 'main'), received)
  assert.equal(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  assert.equal(await btn('远程协作').evaluate((el) => el.getBoundingClientRect().right <= innerWidth), true)
  await click('确认推送')
  await expect(modal).toHaveCount(0)
  assert.equal(git('--git-dir', remote, 'rev-parse', 'main'), published)
  assert.equal(git('rev-parse', 'origin/main'), published)
  assert.deepEqual(errors, [])
  console.log('临时裸仓与两份工作区已通过获取、快进、手机推送和分支确认。')
} finally {
  clearTimeout(timer)
  await browser?.close()
  if (app) {
    app.stdin.end()
    const kill = setTimeout(() => app.kill('SIGKILL'), 5000)
    await closed
    clearTimeout(kill)
  }
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
