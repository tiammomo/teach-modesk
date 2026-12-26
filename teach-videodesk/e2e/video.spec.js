import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'

const click=(page,name)=>page.getByRole('button',{name,exact:true}).click()
test('分析真实帧差后定位两次切镜，点击对应时间完成练习',async({page})=>{
  await page.setViewportSize({width:360,height:780})
  await page.addInitScript(()=>{
    window.completed=[]
    window.addEventListener('desk-complete',event=>window.completed.push(event.detail))
  })
  await page.goto('/video/')
  await click(page,'分析镜头')
  await expect(page.getByText('2 处候选切镜')).toBeVisible()
  await click(page,'跳转 2.00 s')
  await expect.poll(()=>page.evaluate(()=>window.completed)).toEqual(['video'])
  await expect(page.getByLabel('播放位置')).toHaveValue('2')
  expect(await page.locator('.lab-workbench').evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1)
})

test('导出无声 WebM 并用浏览器解码后回读、重新编码',async({page})=>{
  await page.goto('/video/')
  test.skip(!await page.evaluate(()=>typeof VideoEncoder==='function'),'当前浏览器不支持 WebCodecs')
  await page.getByLabel('画面处理').selectOption('cpu')
  await page.getByLabel('起点（秒）').fill('1.9')
  await page.getByLabel('终点（秒）').fill('2.4')
  await page.getByLabel('目标帧率').selectOption('12')
  await click(page,'转码为 WebM')
  await expect(page.getByRole('status').filter({hasText:'VP8 · 6 帧'})).toBeVisible({timeout:12000})
  const download=page.waitForEvent('download')
  await page.getByText('下载 WebM').click()
  const file=await readFile(await (await download).path())
  expect(file.readUInt32BE(0)).toBe(0x1a45dfa3)
  await page.getByLabel('选择视频').setInputFiles({name:'clip.webm',mimeType:'video/webm',buffer:file})
  await expect(page.locator('.preview')).toContainText('0.50 s')
  await expect(page.locator('.preview')).toContainText('clip.webm')
  await click(page,'转码为 WebM')
  await expect(page.getByRole('status').filter({hasText:'VP8 · 12 帧'})).toBeVisible({timeout:12000})
})

test('输入错误字幕或越界区间时不允许转码',async({page})=>{
  await page.goto('/video/')
  const button=page.getByRole('button',{name:'转码为 WebM'})
  await page.getByText(/编辑字幕/).click()
  await page.getByLabel('SRT 字幕').fill('invalid')
  await expect(page.getByRole('alert')).toContainText('字幕格式')
  await expect(button).toBeDisabled()
  await page.getByLabel('SRT 字幕').fill('')
  await page.getByLabel('终点（秒）').fill('15')
  await expect(button).toBeDisabled()
})
