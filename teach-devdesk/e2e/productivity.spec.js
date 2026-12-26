import {test,expect} from '@playwright/test'
const button=(page,name)=>page.getByRole('button',{name,exact:true})

test('启动后直接工作，底栏、命令面板和快捷键均无答题入口',async({page})=>{
  await page.goto('/')
  await expect(page.locator('.desk-main')).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/实训|答题|已掌握|练习|课程与进度/)
  await page.keyboard.press('Alt+F1')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.keyboard.press('F1')
  await expect(page.getByRole('dialog',{name:'快捷键与帮助'})).toBeVisible()
  await expect(page.locator('dialog[open]')).not.toContainText(/练习|实训|Alt \+ F1/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  const query=page.getByRole('combobox',{name:'搜索操作和标签'})
  await query.fill('实训')
  await expect(page.getByText('没有匹配的操作或标签')).toBeVisible()
})

test('专注模式隐藏导航，退出时保留侧栏状态',async({page})=>{
  await page.goto('/#view=json')
  const main=page.locator('main')
  const width=(await main.boundingBox()).width
  await button(page,'专注模式').click()
  await expect(page.locator('.desk-head')).toBeHidden()
  expect((await main.boundingBox()).width).toBeGreaterThan(width)
  await page.keyboard.press('Escape')
  await expect(page.locator('.desk-sidebar')).toBeVisible()
  await button(page,'切换侧栏').click()
  await button(page,'专注模式').click()
  await button(page,'退出专注模式').click()
  await expect(page.locator('.desk-sidebar')).toBeHidden()
})
