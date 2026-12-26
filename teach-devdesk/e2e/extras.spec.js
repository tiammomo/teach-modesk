import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page,name) => page.getByRole('button',{name,exact:true})
const output = page=>page.getByRole('textbox',{name:'结果文本'})

async function edit(page,text) {
  await page.getByRole('textbox',{name:'输入文本'}).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(text)
}

test('正则工具可编辑模板，处理空匹配与超时并恢复', async({page})=>{
  await page.goto('/')
  await button(page,'正则测试').click()
  await expect(output(page)).toContainText('$<day> = "20261208"')
  await button(page,'替换预览').click()
  await page.getByLabel('替换为').fill('[$2]')
  await expect(output(page)).toContainText('[108]')
  await page.getByLabel('正则表达式').fill('^')
  await page.getByLabel('替换为').fill('→')
  await expect(output(page)).toContainText('→订单')
  await page.getByLabel('正则表达式').fill('(')
  await expect(page.getByRole('alert')).toContainText('表达式错误')
  await page.getByLabel('正则表达式').fill('^(a+)+$')
  await edit(page,'a'.repeat(45)+'!')
  await expect(page.getByRole('alert')).toContainText('超时',{timeout:6500})
  await button(page,'示例').click()
  await expect(output(page)).toContainText('20261208')
})

test('Markdown 实时预览和离线导出不会执行源 HTML 或请求外部资源',async({page})=>{
  const external=[]
  page.on('request',req=>{ if (req.url().includes('example.invalid')) external.push(req.url()) })
  await page.goto('/')
  await button(page,'Markdown 预览').click()
  const preview = page.getByRole('article',{name:'Markdown 预览内容'})
  await expect(preview.getByRole('table')).toBeVisible()
  const text = '# 订单清单\n\n<script>window.called=true</script>\n\n![示例](https://example.invalid/banner.png)\n\n[详情](https://example.invalid/details)'
  await edit(page,text)
  await expect(preview.getByRole('heading',{name:'订单清单'})).toBeVisible()
  await expect(preview.locator('img,script,a,iframe')).toHaveCount(0)
  await expect(preview).toContainText('<script>')
  await button(page,'HTML 源码').click()
  await expect(output(page)).toContainText('<h1>订单清单</h1>')
  for (const [name,file] of [['保存 MD','devdesk.md'],['导出 HTML','devdesk.html']]) {
    const downloaded=page.waitForEvent('download')
    await button(page,name).click()
    const doc=await downloaded
    expect(doc.suggestedFilename()).toBe(file)
    const content=await readFile(await doc.path(),'utf8')
    if (file.endsWith('.md')) expect(content).toBe(text)
    else {
      expect(content).toContain('Content-Security-Policy')
      expect(content).not.toMatch(/<script|example\.invalid|<img/)
    }
  }
  expect(external).toEqual([])
  expect(await page.evaluate(()=>!!window.called)).toBe(false)
})

test('XML 格式化、压缩和拒绝 DTD',async({page})=>{
  await page.goto('/')
  await button(page,'XML 格式化').click()
  await expect(output(page)).toContainText('MO20261208108')
  await edit(page,'<doc>\n  <ok/>\n</doc>')
  await button(page,'压缩').click()
  await expect(output(page)).toHaveText('<doc><ok/></doc>')
  await edit(page,'<!DOCTYPE doc><doc/>')
  await expect(page.getByRole('alert')).toContainText('DOCTYPE')
  await expect(button(page,'复制结果')).toBeDisabled()
})

test('Cron 对齐执行时区和 UTC，颜色工具计算透明度，窄屏保持可用',async({page})=>{
  await page.goto('/')
  await button(page,'时间戳转换').click()
  await button(page,'Cron 解析').click()
  await page.setViewportSize({width:360,height:750})
  await expect(page.locator('.dev-tab.active')).toBeInViewport({ratio:0.9})
  await page.getByLabel('参考时间（UTC）').fill('2026-12-26T01:00:00')
  const first = page.getByRole('listitem').first()
  await expect(first).toContainText('2026-12-28 01:00:00 UTC')
  await page.getByLabel('执行时区').selectOption('UTC')
  await expect(first).toContainText('2026-12-28 09:00:00 UTC')
  await page.getByLabel('Cron 表达式').fill('99 * * * *')
  await expect(page.getByRole('alert')).toContainText('分钟')
  await button(page,'切换侧栏').click()
  await button(page,'颜色转换').click()
  await page.getByLabel('输入颜色').fill('hsl(120, 100%, 50%)')
  await expect(page.locator('.colors-output')).toContainText('#00FF00')
  await page.getByLabel('不透明度').fill('50')
  await expect(page.locator('.colors-output')).toContainText('#00FF0080')
  await page.getByLabel('输入颜色').fill('invalid')
  await expect(page.getByRole('alert')).toContainText('HEX')
  expect(await page.locator('.color-tool').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
})
