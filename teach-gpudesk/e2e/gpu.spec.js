import {test,expect} from '@playwright/test'
test('GPU 路线可从首页进入，变更迭代次数后可验收、导出与恢复进度',async({page})=>{
  await page.goto('/courses/')
  await page.getByRole('button',{name:/GPU 与机器学习/}).click()
  await expect(page.locator('article')).toHaveCount(4)
  await page.getByRole('link',{name:'打开 GPUDesk',exact:true}).click()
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
  await expect(page.locator('#study-task')).toContainText('练习已完成')
  const file=page.waitForEvent('download')
  await page.getByRole('button',{name:'导出',exact:true}).click()
  expect((await file).suggestedFilename()).toMatch(/^gpudesk-\d+.json$/)
  await page.getByRole('button',{name:/计算队列/}).click()
  await expect(page.locator('tbody')).toContainText('GPUDesk')
  await page.reload()
  await expect(page.locator('.classhead')).toContainText('已完成')
})
test('七门新课都能打开手机任务栏与深色模式',async({page})=>{
  test.setTimeout(60000)
  await page.setViewportSize({width:360,height:800})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  for(const id of ['gpu','vector','train','llm','vision','video','orbit']){
    await page.goto('/'+id+'/?lesson=1')
    await page.getByRole('button',{name:'关闭练习任务'}).click()
    await page.getByRole('button',{name:'切换主题'}).click()
    await expect(page.locator('.lab-workbench')).toBeVisible()
    expect(await page.locator('.tool').evaluate(el=>el.scrollWidth-el.clientWidth),id).toBeLessThan(2)
  }
  expect(errors).toEqual([])
})
