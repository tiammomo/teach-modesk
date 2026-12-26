import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
test('GPUDesk 切换迭代次数并导出实测结果，刷新后清空本页结果',async({page})=>{
  await page.goto('/gpu/')
  await expect(page.getByRole('heading',{name:'设备与性能'})).toBeVisible()
  const status=await page.request.get('/accelerator/status',{headers:{'X-Desk-Lab':'1'}}).then(r=>r.json())
  if(!status.ready){
    await expect(page.getByRole('alert')).toContainText('setup:compute')
    return
  }
  await page.getByRole('button',{name:'CPU',exact:true}).click()
  const run=page.getByRole('button',{name:'运行基准测试'})
  await run.click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('button',{name:'1 次',exact:true}).click()
  await run.click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  const file=page.waitForEvent('download')
  await page.getByRole('button',{name:'导出',exact:true}).click()
  const data=JSON.parse(await readFile(await (await file).path(),'utf8'))
  expect(data.results.map(run=>run.steps)).toEqual([1,32])
  expect((await file).suggestedFilename()).toMatch(/^gpudesk-\d+.json$/)
  await page.getByRole('button',{name:/计算队列/}).click()
  await expect(page.locator('tbody')).toContainText('GPUDesk')
  await page.reload()
  await expect(page.getByRole('heading',{name:'设备与性能'})).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(0)
})
test('七个计算工具在窄屏上都能直接打开并切换主题',async({page})=>{
  test.setTimeout(60000)
  await page.setViewportSize({width:360,height:800})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  for(const id of ['gpu','vector','train','llm','vision','video','orbit']){
    await page.goto('/'+id+'/')
    await expect(page.locator('.lab-workbench')).toBeVisible()
    await expect(page.locator('body')).not.toContainText(/练习|课程|课堂|学习进度/)
    await page.getByRole('button',{name:'切换主题'}).click()
    await expect(page.locator('.lab-workbench')).toBeVisible()
    expect(await page.locator('.tool').evaluate(el=>el.scrollWidth-el.clientWidth),id).toBeLessThan(2)
  }
  expect(errors).toEqual([])
})
