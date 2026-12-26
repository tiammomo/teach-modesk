import {test,expect} from '@playwright/test'
import {exercises} from '../src/exercises.js'
const button=(page,name)=>page.getByRole('button',{name,exact:true})

test('实训答题核对与本地进度，另开示例页不替换工作台',async({page})=>{
  await page.goto('/')
  await button(page,'订单实训').click()
  const modal=page.getByRole('dialog',{name:'订单实训'})
  await expect(modal).toBeVisible()
  await expect(modal.locator('h3')).toHaveText(exercises[0].title)
  await modal.locator('.answers button').nth((exercises[0].correct+1)%3).click()
  await expect(modal).toContainText('再试一次')
  const child=page.waitForEvent('popup')
  await modal.getByRole('link',{name:'另开示例页'}).click()
  const sample=await child
  await expect(sample.locator('main')).toBeVisible()
  await sample.close()
  await expect(modal).toBeVisible()
  await modal.locator('.answers button').nth(exercises[0].correct).click()
  await expect(modal).toContainText('答对了')
  await page.reload()
  await page.keyboard.press('Alt+F1')
  await expect(modal.locator('h3')).toHaveText(exercises[1].title)
  await page.setViewportSize({width:350,height:710})
  for (const [i,q] of exercises.entries()) {
    if (i===0) continue
    await expect(modal.locator('h3')).toHaveText(q.title)
    await modal.locator('.answers button').nth(q.correct).click()
    await modal.locator('footer .primary').click()
  }
  await expect(modal).toBeHidden()
  await button(page,'订单实训').click()
  await expect(modal).toContainText('3 / 3')
  expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
})

test('专注模式隐藏导航，退出时保留侧栏状态',async({page})=>{
  await page.goto('/')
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
