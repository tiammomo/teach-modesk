import { test,expect } from '@playwright/test'
import {readFile} from 'node:fs/promises'
const button = (page,name)=>page.getByRole('button',{name,exact:true})
async function launchSettings(page) {
  await button(page,'界面设置').click()
  await button(page,'启动与迁移').click()
}
test('启动设置可导出、预览后确认导入，实训始终从初始页打开',async({page})=>{
  await page.goto('/')
  await launchSettings(page)
  const choice=page.getByRole('combobox',{name:'启动页面'})
  const older=await page.context().newPage()
  await older.goto('/#demo')
  await older.locator('.desk-main').waitFor()
  await choice.selectOption('projects')
  await expect(page.locator('.entry a')).toHaveAttribute('href',/#view=projects$/)
  const file=page.waitForEvent('download')
  await button(page,'导出设置').click()
  const buffer=await readFile(await (await file).path())
  expect(JSON.parse(buffer).app).toBe('DockDesk')
  await choice.selectOption('containers')
  const upload=page.getByLabel('选择设置文件')
  await upload.setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from('{"mode":"dark"}')})
  await expect(page.getByRole('alert')).toContainText('无法读取此设置')
  await upload.setInputFiles({name:'ok.json',mimeType:'application/json',buffer})
  await expect(choice).toHaveValue('containers')
  await button(page,'确认应用').click()
  await expect(choice).toHaveValue('projects')
  await older.goto('about:blank')
  await older.close()
  await page.reload()
  await launchSettings(page)
  await expect(button(page,'使用当前页')).toBeDisabled()
  await page.keyboard.press('Escape')
  await button(page,'订单实训').click()
  const popup=page.waitForEvent('popup')
  await page.getByRole('link',{name:'另开示例页'}).click()
  const other=await popup
  await launchSettings(other)
  await expect(button(other,'使用当前页')).toBeEnabled()
  await other.close()
})

test('入口只定位页面，真实项目必须手动确认，无额外业务请求',async({page})=>{
  const requests=[]
  page.on('request',r=>{if(r.method()==='POST' && !r.url().endsWith('/api/desk/status')) requests.push(r.url())})
  const name='DockDesk'
  const id=name==='GitDesk'?'open':name==='DockDesk'?'connect':'sheet'
  await page.goto('/#view='+id)
  if(name==='DevDesk') await expect(page.locator('.sheet-grid')).toBeVisible()
  else await expect(page.locator('dialog[open]')).toBeVisible()
  expect(requests).toEqual([])
  await page.goto('/?test=2#view=refresh')
  await expect(page.locator('main')).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(requests).toEqual([])
})
