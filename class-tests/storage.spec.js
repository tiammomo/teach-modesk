import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'

test('存储空间不足时，学员可从练习页直接下载刚完成的记录',async({page})=>{
  await page.addInitScript(()=>{
    const save=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
      if(key==='moyuan.classroom.v1') throw new DOMException('配额已满','QuotaExceededError')
      return save.call(this,key,value)
    }
  })
  await page.goto('/api/?lesson=1')
  await page.getByRole('radio',{name:'首条记录状态和预期不一致'}).check()
  await page.getByRole('button',{name:'核对答案'}).click()
  const alert=page.getByRole('alert').filter({hasText:'进度暂未保存'})
  await expect(alert).toBeVisible()
  const downloaded=page.waitForEvent('download')
  await alert.getByRole('button',{name:'导出学习记录'}).click()
  const file=await downloaded
  expect(JSON.parse(await readFile(await file.path(),'utf8')).completed).toEqual(['api'])
})
