import { test,expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const button=(page,name)=>page.getByRole('button',{name,exact:true})
const logs=page=>page.getByRole('dialog',{name:'文件历史'})

test('从退款修复追溯原始作者，键盘定位、查看差异并下载',async({page})=>{
  await page.goto('/#view=history')
  await button(page,'文件历史').click()
  const dialog=logs(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.item')).toHaveCount(2)
  const jump=dialog.getByRole('spinbutton',{name:'行号'})
  await jump.fill('5')
  await jump.press('Enter')
  await expect(dialog.locator('[data-row="5"]')).toBeFocused()
  await expect(dialog.locator('footer')).toContainText('林知夏')
  await page.keyboard.press('Home')
  await expect(dialog.locator('footer')).toContainText('陈一帆')
  await button(dialog,'定位来源提交').click()
  await expect(dialog.locator('.item[aria-pressed=true]')).toContainText('初始化订单服务')
  await expect(dialog.locator('.scroll')).not.toContainText('refunded')
  await dialog.locator('.item').first().click()
  await button(dialog,'此次差异').click()
  await expect(dialog.locator('.changeset .add').filter({hasText:'refunded'})).toHaveCount(1)
  const pending=page.waitForEvent('download')
  await button(dialog,'下载当前内容').click()
  const download=await pending
  expect(download.suggestedFilename()).toMatch(/\.diff$/)
  expect(await readFile(await download.path(),'utf8')).toContain('+    .filter')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('从工作区查看历史版本，窄屏切换版本与搜索',async({page})=>{
  await page.setViewportSize({width:320,height:660})
  await page.goto('/#view=history')
  await page.locator('.tab').filter({hasText:'工作区'}).click()
  await button(page,'文件历史').click()
  const dialog=logs(page)
  await expect(dialog.locator('.scroll')).toContainText('ORDER_TTL = 300')
  await expect(dialog.locator('.scroll')).not.toContainText('ORDER_TTL = 120')
  await dialog.getByRole('textbox',{name:'筛选文件历史'}).fill('初始化')
  await dialog.locator('.item').click()
  await expect(dialog.locator('.scroll')).toContainText('ORDER_TTL = 1200')
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
})

test('真实仓沿重命名定位来源版本，下载保留原换行和未提交编辑',async({page})=>{
  const cwd=await mkdtemp(join(tmpdir(),'gitdesk-history-'))
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe'})
  try {
    git('init','-q','--initial-branch=main')
    git('config','user.name','Demo')
    git('config','user.email','demo@example.invalid')
    git('config','commit.gpgsign','false')
    git('config','core.autocrlf','false')
    const text='original\r\nsecond\r\nthird'
    await writeFile(join(cwd,'old.ts'),text)
    git('add','old.ts')
    git('commit','-qm','start')
    git('mv','old.ts','new.ts')
    git('commit','-qm','rename')
    await writeFile(join(cwd,'new.ts'),'original\r\nupdated\r\nthird')
    git('commit','-qam','edit')
    await writeFile(join(cwd,'new.ts'),'outside')
    await page.goto('/#view=history')
    await button(page,'打开仓库').click()
    await page.getByRole('textbox',{name:'仓库根目录的绝对路径'}).fill(cwd)
    await button(page,'只读打开').click()
    await expect(page.locator('.tools')).toContainText('new.ts')
    await button(page,'文件历史').click()
    const dialog=logs(page)
    await expect(dialog.locator('footer')).toContainText('start')
    await button(dialog,'定位来源提交').click()
    await expect(dialog.locator('.version')).toContainText('old.ts')
    const pending=page.waitForEvent('download')
    await button(dialog,'下载当前内容').click()
    const download=await pending
    expect(await readFile(await download.path(),'utf8')).toBe(text)
    expect(await readFile(join(cwd,'new.ts'),'utf8')).toBe('outside')
  } finally {
    await rm(cwd,{recursive:true,force:true})
  }
})
