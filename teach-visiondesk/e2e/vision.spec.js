import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'

const click=(page,name)=>page.getByRole('button',{name,exact:true}).click()
async function open(page){
  await page.addInitScript(()=>{
    window.completed=[]
    window.addEventListener('desk-complete',event=>window.completed.push(event.detail))
  })
  await page.goto('/vision/')
  await expect(page.getByRole('button',{name:'导出 PNG'})).toBeEnabled({timeout:10000})
}

test('对比色键分离前后，取回包含透明背景的 PNG，再批量处理两张图片',async({page})=>{
  await open(page)
  await page.getByLabel('去除底色').check()
  await expect(page.getByRole('button',{name:'导出 PNG'})).toBeDisabled()
  await click(page,'处理图像')
  await expect(page.getByRole('button',{name:'导出 PNG'})).toBeEnabled()
  const alpha=await page.getByLabel('输出图像').evaluate(c=>{
    const ctx=c.getContext('2d')
    return [ctx.getImageData(0,0,1,1).data[3],ctx.getImageData(c.width/2,c.height/2,1,1).data[3]]
  })
  expect(alpha).toEqual([0,255])
  await click(page,'结果')
  await expect.poll(()=>page.evaluate(()=>window.completed)).toEqual(['vision'])
  const download=page.waitForEvent('download')
  await click(page,'导出 PNG')
  const png=await readFile(await (await download).path())
  expect(png.readUInt32BE(0)).toBe(0x89504e47)
  expect(png.readUInt32BE(16)).toBe(864)
  await page.getByLabel('选择图片').setInputFiles(['a','b'].map(name=>({name:name+'.png',mimeType:'image/png',buffer:png})))
  await click(page,'批量处理')
  await expect(page.locator('a[download]')).toHaveCount(2,{timeout:10000})
})

test('关闭 WebGL 后仍可在窄屏运行 CPU 处理和两倍插值',async({page})=>{
  await page.setViewportSize({width:360,height:780})
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:get.call(this,type,...args)}
  })
  await open(page)
  await expect(page.getByLabel('处理引擎')).toHaveValue('cpu')
  await page.getByLabel('输出倍率').selectOption('2')
  await click(page,'处理图像')
  await expect(page.getByLabel('输出图像')).toHaveAttribute('width','1728')
  await expect(page.locator('.lab-workbench')).toContainText('CPU 耗时')
  expect(await page.locator('.lab-workbench').evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1)
})

test('单图学习报告样本数并核对两条推理路径的结果',async({page})=>{
  await open(page)
  const engine=page.getByLabel('处理引擎')
  const first=await engine.inputValue()
  await page.getByLabel('输出倍率').selectOption('learn')
  await click(page,'处理图像')
  await expect(page.locator('.preview')).toContainText('4096 个训练块')
  await expect(page.getByLabel('输出图像')).toHaveAttribute('width','1728')
  const sample=()=>page.getByLabel('输出图像').evaluate(c=>
    [...c.getContext('2d').getImageData(660,420,48,48).data])
  const result=await sample()
  if(first==='webgl') {
    await expect(page.locator('.preview')).toContainText('WebGL 2 推理')
    await engine.selectOption('cpu')
    await click(page,'处理图像')
    await expect(page.locator('.preview')).toContainText('CPU 推理')
    const cpu=await sample()
    expect(cpu.reduce((total,v,i)=>total+Math.abs(v-result[i]),0)/cpu.length).toBeLessThan(1)
  }
})
