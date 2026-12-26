import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import QRCode from 'qrcode'

async function open(page, name) {
  await page.keyboard.press('ControlOrMeta+Shift+p')
  const search = page.getByRole('combobox', { name: '搜索操作和标签' })
  await search.fill(name)
  await search.press('Enter')
  await expect(page.locator('.media-tool')).toBeVisible()
}

test('二维码生成、中文导出和本地识别往返，无内容上传', async ({page}) => {
  const requests = []
  page.on('request', r => {
    if (r.method() !== 'GET' && new URL(r.url()).pathname !== '/api/desk/status') requests.push(r.url())
  })
  await page.goto('/')
  await open(page, '二维码')
  const input = page.getByLabel('文本或链接')
  const text = '订单 MO20261208108 / 杭州 📦'
  await input.fill(text)
  await page.getByLabel('边长', {exact:true}).selectOption('1024')
  const qr = page.getByAltText('生成的二维码')
  await expect(qr).toHaveJSProperty('naturalWidth', 1024)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', {name:'下载 PNG'}).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('qrcode.png')
  const buffer = await readFile(await download.path())
  await page.getByRole('button', {name:'识别二维码'}).click()
  await page.getByLabel('选择二维码图片').setInputFiles({ name:'测试.png', mimeType:'image/png', buffer })
  await expect(page.getByLabel('识别结果')).toHaveValue(text)
  await page.getByRole('button', {name:'用结果生成二维码'}).click()
  await expect(input).toHaveValue(text)
  await input.fill('a'.repeat(3300))
  await expect(page.getByRole('alert')).toContainText('内容过长')
  await expect(page.getByRole('button', {name:'下载 PNG'})).toBeDisabled()
  expect(requests).toEqual([])
})

test('窄屏图片转换、比较与错误恢复', async ({page}) => {
  await page.setViewportSize({width:375,height:812})
  await page.goto('/')
  await open(page, '图片压缩')
  const input = page.getByLabel('本机图片')
  await input.setInputFiles({ name:'bad.jpg', mimeType:'image/jpeg', buffer:Buffer.from('not an image') })
  await expect(page.getByRole('alert')).toContainText('无法解码')
  const buffer = await QRCode.toBuffer('MO20261208108',{width:512})
  await input.setInputFiles({name:'order.png',mimeType:'image/png',buffer})
  await page.getByLabel('输出格式', {exact:true}).selectOption('jpeg')
  const edge = page.getByLabel('最长边（像素）')
  await edge.fill('160')
  await expect(page.locator('.media-result')).toContainText('160 × 160 px')
  await page.getByRole('button', {name:'对比原图'}).click()
  await expect(page.getByLabel('图片预览')).toHaveJSProperty('width',512)
  await page.getByRole('button', {name:'查看结果'}).click()
  await expect(page.getByLabel('图片预览')).toHaveJSProperty('width',160)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', {name:'下载图片'}).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('order-converted.jpg')
  const data = await readFile(await download.path())
  expect(data.readUInt16BE(0)).toBe(0xffd8)
  expect(await page.locator('.media-tool').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await edge.fill('0')
  await expect(page.getByRole('alert')).toContainText('最长边')
  await expect(page.getByRole('button', {name:'下载图片'})).toBeDisabled()
})
