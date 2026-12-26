// Use only a temporary local worktree, with no user config, hooks or remotes.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const defaultProgram = '../../bin/teach-gitdesk' + (process.platform === 'win32' ? '.exe' : '')
const program = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL(defaultProgram, import.meta.url))
const cwd = await mkdtemp(join(tmpdir(), 'modesk-git-'))
const file = join(cwd, 'delta.txt')
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  HOME: cwd,
  USERPROFILE: cwd,
  LOCALAPPDATA: cwd,
  TEMP: cwd,
  TMP: cwd,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_ALLOW_PROTOCOL: '',
  GIT_TERMINAL_PROMPT: '0',
}
const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trimEnd()
let app, browser, closed, timer
try {
  git('init', '-q', '--initial-branch=main')
  git('config', 'user.name', 'Local')
  git('config', 'user.email', 'local@example.invalid')
  await writeFile(file, 'start\n')
  git('add', 'delta.txt')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  await writeFile(file, 'staged\n')
  git('add', 'delta.txt')
  await writeFile(file, 'working\n')
  app = spawn(program, ['-port', '0'], {
    cwd,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...env, MODESK_MANAGED: '1', DESK_SUITE: '0', GITDESK_ALLOW_STAGE: '1' },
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
  await click('本地操作')
  await page.getByLabel('提交标题').fill('本地测试')
  await click('预览提交')
  const diff = page.getByLabel('全部已暂存变更')
  await expect(diff).toContainText('+staged')
  await expect(diff).not.toContainText('working')
  assert.equal(git('rev-parse', 'HEAD'), base)
  await click('确认本地提交')
  await expect(page.locator('dialog.git-local')).toHaveCount(0)
  await expect(page.locator('body')).toContainText('本地测试')
  assert.equal(git('rev-parse', 'HEAD^'), base)
  assert.equal(git('show', 'HEAD:delta.txt'), 'staged')
  assert.equal(await readFile(file, 'utf8'), 'working\n')
  await page.setViewportSize({ width: 360, height: 700 })
  await click('本地操作')
  await click('新建分支')
  await page.getByLabel('新分支名').fill('feature/order')
  await click('预览分支')
  await click('确认新建分支')
  await expect(page.locator('dialog.git-local')).toHaveCount(0)
  assert.equal(git('branch', '--show-current'), 'main')
  assert.equal(git('rev-parse', 'feature/order'), git('rev-parse', 'HEAD'))
  assert.deepEqual(errors, [])
  console.log('本地提交和分支验证通过，保留未暂存内容和当前分支。')
} finally {
  clearTimeout(timer)
  await browser?.close()
  if (app) {
    app.stdin.end()
    const kill = setTimeout(() => app.kill('SIGKILL'), 5000)
    await closed
    clearTimeout(kill)
  }
  await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
}
