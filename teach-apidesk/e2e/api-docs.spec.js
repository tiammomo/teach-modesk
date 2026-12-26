import { test, expect } from '@playwright/test'
import { exampleDocs } from '../src/api-docs.mjs'

async function ready(page) {
  await page.goto('/')
  await expect(page.locator('.api-response')).toContainText('200 OK')
  return page.getByRole('dialog',{name:'导入接口文档'})
}

test('预览多项，筛选不会暗中扩大勾选范围，草稿要确认目标后才可发送', async ({page,baseURL}) => {
  const dialog = await ready(page)
  const calls = []
  page.on('request', req => { if (req.url().endsWith('/api/send')) calls.push(req.postDataJSON()) })
  await page.getByRole('button',{name:'导入接口文档'}).click()
  await dialog.getByRole('button',{name:/Postman 示例/}).click()
  await expect(dialog.locator('.entry')).toHaveCount(5)
  await expect(dialog.getByText('导入 0 个请求')).toBeDisabled()
  await dialog.getByLabel('筛选方法').selectOption('GET')
  await dialog.getByLabel('搜索文档接口').fill('orders')
  await dialog.getByLabel('全选筛选结果').check()
  await expect(dialog.getByText('导入 2 个请求')).toBeEnabled()
  await dialog.getByLabel('筛选方法').selectOption('POST')
  await expect(dialog).toContainText('筛选外已选 2 项')
  await expect(dialog.locator('.details pre')).toContainText('599')
  await dialog.getByText('导入 2 个请求').click()
  await expect(page.locator('.api-tabbar .tab')).toHaveCount(4)
  await expect(page.locator('.api-tabbar .api-changed')).toHaveCount(2)
  await expect(page.locator('.api-response')).toContainText('已从 Postman v2.1 导入')
  expect(calls).toHaveLength(0)
  let prompt
  page.once('dialog', async d => { prompt = d.message(); await d.dismiss() })
  await page.locator('.api-send').click()
  expect(prompt).toContain('GET  ' + baseURL + '/demo/v1/orders')
  expect(prompt).not.toContain('completed')
  expect(calls).toHaveLength(0)
  page.once('dialog', d => d.accept())
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.api-response')).toContainText('200 OK')
  expect(calls).toHaveLength(1)
  await page.getByLabel('请求地址').fill('https://example.invalid/{{baseUrl}}')
  await page.route('**/api/send',route=>route.abort())
  page.once('dialog',async d => { prompt = d.message(); await d.dismiss() })
  await page.locator('.api-send').click()
  expect(prompt).toContain('https://example.invalid/…')
  expect(prompt).not.toContain(baseURL)
  expect(calls).toHaveLength(1)
  await page.reload()
  await expect(page.locator('.api-tabbar .tab')).toHaveCount(2)
})

test('OpenAPI 临时集合不写浏览器存储，清空保留正在编辑的未保存草稿', async ({page}) => {
  const dialog = await ready(page)
  const before = await page.evaluate(()=>JSON.stringify(localStorage))
  await page.getByRole('button',{name:'导入接口文档'}).click()
  await dialog.getByRole('button',{name:/OpenAPI 示例/}).click()
  await dialog.getByLabel('全选筛选结果').check()
  await dialog.getByRole('button',{name:'临时集合'}).click()
  await dialog.getByText('导入 6 个请求').click()
  await expect(page.locator('.api-tree')).toContainText('商品目录')
  await expect(page.locator('.api-tabbar .tab')).toHaveCount(3)
  await page.locator('.api-tree').getByText('按订单号查询').click()
  await page.locator('.api-send').click()
  await expect(page.locator('.api-response')).toContainText('单花括号')
  page.once('dialog',d => d.accept())
  await page.getByTitle('清空临时导入').click()
  await expect(page.locator('.api-tree')).not.toContainText('商品目录')
  await expect(page.locator('.api-tabbar .api-changed')).toHaveCount(2)
  await expect(page.getByLabel('请求地址')).toHaveValue('{{baseUrl}}/v1/orders/{orderId}')
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).toEqual(before)
})

test('导入文件忽略脚本、认证，单独持久化后仍需确认外部目标', async ({page}) => {
  const dialog = await ready(page)
  const requests = []
  page.on('request', r => { if (r.url().endsWith('/api/send') || r.url().includes('external.invalid')) requests.push(r.url()) })
  const raw = {...exampleDocs.postman,variable:[{key:'baseUrl',value:'LEAK'}], item:[
    {name:'外部目录',auth:{type:'apikey',apikey:[{key:'key',value:'project'},{key:'in',value:'query'}]},item:[
      {name:'嵌套目录',item:[{name:'外部示例',request:{method:'GET',
        url:'https://external.invalid/lookup?token=LEAK&project=LEAK&ok=yes',
        header:[{key:'Cookie',value:'LEAK'}]},event:[{script:{exec:['window.ran=true']}}]}]},
    ]},
    {name:'文件上传',request:{method:'POST',url:'https://external.invalid',body:{mode:'file'}}},
  ]}
  await page.keyboard.press('Control+Shift+p')
  const search = page.getByRole('combobox',{name:'搜索操作和标签'})
  await search.fill('Postman')
  await search.press('Enter')
  const file = dialog.locator('input[type=file]')
  await file.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from([255])})
  await expect(dialog.getByRole('alert')).toContainText('UTF-8')
  await file.setInputFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))})
  await expect(dialog.getByLabel('选择文件上传')).toBeDisabled()
  await expect(dialog.locator('.details')).not.toContainText('LEAK')
  await dialog.getByLabel('全选筛选结果').check()
  await dialog.getByText('导入 1 个请求').click()
  await expect(page.getByLabel('请求地址')).toHaveValue('https://external.invalid/lookup?ok=yes')
  await page.keyboard.press('Control+s')
  await page.getByLabel('保留在此浏览器').check()
  await page.getByRole('button',{name:'保存请求'}).click()
  expect(await page.evaluate(()=>window.ran)).toBeUndefined()
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('LEAK')
  await page.reload()
  await expect(page.locator('.api-response')).toContainText('200 OK')
  requests.length=0
  await page.locator('.api-tree').getByText('外部示例').click()
  await page.route('**/api/send',route=>route.abort())
  let target
  page.once('dialog',async d=>{ target = d.message(); await d.dismiss() })
  await page.locator('.api-send').click()
  expect(target).toContain('https://external.invalid/lookup')
  expect(requests).toEqual([])
})

test('窄屏深色粘贴 JSON，不读取外部引用，超出标签数量可转临时集合', async ({page}) => {
  await page.emulateMedia({colorScheme:'dark'})
  await page.setViewportSize({width:320,height:720})
  const dialog = await ready(page)
  const outgoing = []
  page.on('request', r => { if (r.url().includes('external.invalid') || r.url().endsWith('/api/send')) outgoing.push(r.url()) })
  await page.getByRole('button',{name:'切换侧栏',exact:true}).click()
  await page.getByRole('button',{name:'导入接口文档'}).click()
  await dialog.getByText('粘贴 JSON').click()
  const paths = Object.fromEntries(Array.from({length:13},(_,i)=>['/v1/doc-'+i,{get:{summary:'测试'+i,parameters:[{$ref:'https://external.invalid/param'}]}}]))
  await dialog.getByLabel('接口文档 JSON').fill(JSON.stringify({...exampleDocs.openapi,paths}))
  await dialog.getByText('预览接口').click()
  await expect(dialog.locator('.details')).toContainText('本地引用')
  await dialog.getByLabel('全选筛选结果').check()
  const submit = dialog.getByText('导入 13 个请求')
  await expect(submit).toBeDisabled()
  await dialog.getByRole('button',{name:'临时集合'}).click()
  await expect(submit).toBeEnabled()
  for (const el of [dialog,dialog.locator('.request-list'),dialog.locator('.details')]) {
    expect(await el.evaluate(node=>node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  }
  await expect(submit).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(outgoing).toEqual([])
})

test('导入 OpenAPI 后预览、保存和重开发送均保留高精度金额和 ID 原文', async ({page}) => {
  const dialog = await ready(page)
  await page.getByRole('button',{name:'导入接口文档'}).click()
  await dialog.getByText('粘贴 JSON').click()
  await dialog.getByLabel('接口文档 JSON').fill(`{"openapi":"3.1.0","paths":{"/v1/orders":{"post":{
    "summary":"精度测试",
    "parameters":[{"name":"id","in":"query","example":9007199254740993}],
    "requestBody":{"content":{"application/json":{"example":{"amount":1234567890123456.78,"price":1.500e+04}}}}
  }}}}`)
  await dialog.getByText('预览接口').click()
  await expect(dialog.locator('.details pre')).toContainText('1234567890123456.78')
  await dialog.getByLabel('全选筛选结果').check()
  await dialog.getByText('导入 1 个请求').click()
  await expect(page.getByLabel('请求地址')).toHaveValue('{{baseUrl}}/v1/orders?id=9007199254740993')
  await page.keyboard.press('Control+s')
  await page.getByLabel('保留在此浏览器').check()
  await page.getByRole('button',{name:'保存请求'}).click()
  await page.reload()
  await expect(page.locator('.api-response')).toContainText('200 OK')
  await page.locator('.api-tree').getByText('精度测试').click()
  const send = page.waitForRequest(req=>req.url().endsWith('/api/send'))
  page.once('dialog',d => d.accept())
  await page.locator('.api-send').click()
  const payload = (await send).postDataJSON()
  expect(payload.url).toContain('id=9007199254740993')
  expect(payload.body.replace(/\s/g,'')).toEqual('{"amount":1234567890123456.78,"price":1.500e+04}')
})
