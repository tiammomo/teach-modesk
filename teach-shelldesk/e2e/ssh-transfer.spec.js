import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { startFiles } from '../test/ssh-file-fixture.mjs'

async function open(page, server) {
  await page.goto('/')
  await page.locator('.desk-tools').getByText('新建连接').click()
  const form = page.locator('dialog[open] form')
  await form.getByLabel('主机地址').fill('127.0.0.1')
  await form.getByLabel('端口').fill(String(server.port))
  await form.getByLabel('用户名').fill('demo')
  await form.getByPlaceholder('连接时输入').fill(server.password)
  await form.getByRole('button', {name:'连接',exact:true}).click()
  await page.getByRole('button', {name:'信任并连接'}).click()
  const pane = page.locator('.ssh-pane:visible')
  await expect(pane).toContainText('SSH 已连接')
  await pane.locator('.ssh-file-toggle').click()
  const files = pane.locator('.ssh-files')
  await expect(files.getByTitle('上传新文件到当前目录')).toBeEnabled()
  const dialog = files.getByRole('dialog')
  const choose = async (name, buffer = Buffer.from('no overwrite')) => {
    await files.getByLabel('选择上传文件').setInputFiles({name, mimeType:'application/octet-stream', buffer})
    await expect(dialog).toContainText('/test/' + name)
    await expect(dialog).toContainText('demo@127.0.0.1')
    await expect(dialog).toContainText(String(server.port))
  }
  const confirm = () => dialog.getByRole('button', {name:'确认上传'}).click()
  return { files, dialog, choose, confirm, pane }
}

test('上传前确认主机和目录，按块传输，下载超过 2 MiB 的文件并校验一致，拒绝覆盖和符号链接', async ({page}) => {
  const server = await startFiles({uploads:true})
  try {
    const {files, dialog, choose, confirm} = await open(page, server)
    const initial = server.state.channels
    await page.setViewportSize({width:360,height:720})
    await choose('first.txt')
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await dialog.getByRole('button',{name:'取消'}).click()
    expect(server.state.channels).toBe(initial)
    const name = 'new 订单.bin'
    const content = Buffer.alloc(2 * 1024 * 1024 + 262, 203)
    content.write('first', 0)
    content.write('last', content.length - 4)
    await choose(name, content)
    await confirm()
    await expect(files.getByText('已上传 ' + name)).toBeVisible()
    expect(server.records.get(name).equals(content)).toBe(true)
    expect(server.state.writes).toBe(Math.ceil(content.length / 32768))
    expect([...server.records.keys()].filter(name => name.startsWith('.modesk-'))).toEqual([])
    const [file] = await Promise.all([
      page.waitForEvent('download'), files.getByTitle('下载 ' + name, {exact:true}).click(),
    ])
    expect((await readFile(await file.path())).equals(content)).toBe(true)
    for (const duplicate of [name,'symlink']) {
      await choose(duplicate)
      await confirm()
      await expect(files.getByRole('alert')).toContainText('同名')
    }
    expect(server.records.get(name).equals(content)).toBe(true)
    expect(server.records.get('symlink')).toBe(null)
    const stored = await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))
    expect(stored).not.toContain(name)
    expect(stored).not.toContain(server.password)
    expect(server.state.auth).toBe(1)
    expect(server.state.input).toBe('')
  } finally {server.close()}
})

test('取消上传清理临时文件，拒绝竞态覆盖和目录链接，终端仍可输入', async ({page}) => {
  const server = await startFiles({uploads:true})
  try {
    const {files, dialog, choose, confirm, pane} = await open(page, server)
    const tempFiles = () => [...server.records.keys()].filter(s => s.startsWith('.modesk-'))
    server.state.slow = true
    await choose('cancel.bin', Buffer.alloc(256 * 1024, 81))
    await confirm()
    await expect.poll(() => server.state.writes).toBeGreaterThan(0)
    await dialog.getByRole('button',{name:'取消上传'}).click()
    await expect.poll(tempFiles).toEqual([])
    expect(server.records.has('cancel.bin')).toBe(false)
    server.state.slow = false
    server.state.race = true
    await choose('clash.txt')
    await confirm()
    await expect(files.getByRole('alert')).toContainText('同名')
    expect(server.records.get('clash.txt').toString()).toBe('another writer')
    expect(tempFiles()).toEqual([])
    server.state.directoryLink = true
    await choose('parent.txt')
    await confirm()
    await expect(files.getByRole('alert')).toContainText('目标目录包含链接')
    expect(server.records.has('parent.txt')).toBe(false)
    await pane.locator('.xterm').click()
    await page.keyboard.type('ready')
    await expect.poll(() => server.state.input).toBe('ready')
  } finally {server.close()}
})

test('无硬链接扩展时拒绝上传，仍可读取文件', async ({page}) => {
  const server = await startFiles()
  try {
    const {files, choose, confirm} = await open(page, server)
    await choose('unsupported.txt')
    await confirm()
    await expect(files.getByRole('alert')).toContainText('硬链接扩展')
    expect(server.state.opens).toEqual([])
    await files.getByTitle('access.log', {exact:true}).click()
    await expect(files.locator('pre')).toHaveText(server.text.toString())
  } finally {server.close()}
})
