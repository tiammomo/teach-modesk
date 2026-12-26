// Optional real-driver smoke check. Run separately from the offline suite.
// Only two loopback PostgreSQL/MySQL fixtures with a synthetic orders table
// are supported. Keep credentials off argv, the environment and reports.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

async function start() {
  const suffix=process.platform==='win32' ? '.exe' : ''
  const exe=fileURLToPath(new URL('../../bin/teach-datadesk'+suffix,import.meta.url))
  const child=spawn(exe,['-port','0'],{stdio:['ignore','pipe','inherit']})
  const closed=new Promise(resolve=>child.once('close',resolve))
  const close=async()=>{child.kill('SIGTERM');await closed}
  const lines=createInterface({input:child.stdout})
  try {
    const origin=await new Promise((resolve,reject)=>{
      const fail=()=>reject(new Error('无法启动 DataDesk，请先在仓库根目录运行 npm run build:full。'))
      child.once('error',fail)
      child.once('close',fail)
      lines.once('line',text=>{
        const match=/^DataDesk\s+(http:\/\/127\.0\.0\.1:\d+)$/.exec(text)
        if(match) resolve(match[1])
        else fail()
      })
    })
    return {origin,close}
  } catch (error) {
    await close()
    throw error
  } finally { lines.close() }
}

function inputs() {
  try {
    const config = JSON.parse(readFileSync(0, 'utf8'))
    for (const key of ['postgres','mysql']) {
      const row=config[key]
      if (!Number.isInteger(row.port) || row.port<1 || row.port>65535 ||
          ![row.database,row.user,row.password,row.ca].every(v => typeof v==='string' && v)) throw new Error()
    }
    return config
  } catch {
    throw new Error('请从标准输入提供两个本地测试库的配置，格式见 docs/guide.md。')
  }
}

const config=inputs()
const checkRelations=process.argv.includes('--relations')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH})
let server
try {
  server=await start()
  for (const [key,label] of [['postgres','PostgreSQL'],['mysql','MySQL']]) {
    const page=await browser.newPage({locale:'zh-CN'})
    page.setDefaultTimeout(12000)
    let step='TLS 连接和表结构'
    try {
      const {port,database,user,password,ca}=config[key]
      await page.goto(server.origin)
      await page.locator('.db-grid tbody tr').first().waitFor()
      await page.getByRole('button',{name:'新建连接'}).click()
      const dialog=page.getByRole('dialog')
      await dialog.getByRole('button',{name:label,exact:true}).click()
      for (const [field,value] of [
        ['主机','127.0.0.1'],['端口',String(port)],['数据库',database],
        ['用户名',user],['密码',password],['CA 证书',ca],
      ]) await dialog.getByLabel(field).fill(value)
      await dialog.getByRole('button',{name:'连接数据库'}).click()
      await dialog.waitFor({state:'hidden'})
      const editor=page.locator('.cm-content')
      await editor.filter({hasText:'orders'}).waitFor()
      step='只读查询'
      await editor.fill("SELECT order_no, amount FROM orders WHERE order_no='MO20261208108';")
      await page.locator('.db-go').click()
      const row=page.locator('.db-grid tbody tr')
      await row.first().waitFor()
      assert.equal(await row.count(),1)
      assert.match(await row.textContent(),/599\.00/)
      step='高精度列统计'
      await page.getByRole('button',{name:'列统计'}).click()
      await page.getByLabel('统计列').selectOption('1')
      const range=page.locator('.db-summary .range')
      await range.waitFor()
      assert.match(await range.textContent(),/十进制文本比较.*599\.00/)
      await page.keyboard.press('Escape')
      step='执行计划和原始 JSON'
      await page.locator('.db-explain').click()
      await page.locator('.plan-node').first().waitFor()
      await page.getByRole('button',{name:'原始计划',exact:true}).click()
      const raw=JSON.parse(await page.locator('.db-plan-raw').textContent())
      assert.ok(key==='postgres' ? raw[0]?.Plan : raw.query_block)
      if (checkRelations) {
        step='可见外键和索引'
        const requests=[]
        page.on('request',request=>{if(request.url().endsWith('/api/query')) requests.push('query')})
        await page.getByRole('button',{name:'表关系图'}).click()
        const graph=page.getByRole('dialog',{name:'表关系图'})
        const link=graph.locator('.relationship').filter({hasText:'fk_location'})
        await link.waitFor()
        assert.equal(await link.locator('.mapping').count(),2)
        await graph.getByRole('button',{name:/^索引/}).click()
        const index=graph.locator('.index-row').filter({hasText:'ix_city'})
        assert.deepEqual(await index.locator('.keys span').allTextContents(),['city','amount'])
        await graph.getByRole('button',{name:/^关联/}).click()
        await link.locator('.inspect').click()
        step='复合 JOIN 草稿'
        const sql=(await graph.locator('.draft pre').textContent()).replace(/["`]/g,'')
        assert.match(sql,/ON src\.region = dst\.region\s+AND src\.site = dst\.site/)
        await graph.getByRole('button',{name:'生成 JOIN 草稿'}).click()
        await editor.filter({hasText:'warehouses'}).waitFor()
        assert.equal(requests.length,0)
        step='运行复合 JOIN'
        await page.locator('.db-go').click()
        await row.first().waitFor()
        assert.equal(await row.count(),2)
        assert.equal(requests.length,1)
      }
      step='浏览器存储'
      assert.equal(await page.evaluate(password =>
        JSON.stringify([localStorage,sessionStorage]).includes(password),password),false)
      console.log('✓',label,'· TLS、结构、查询、十进制文本、执行计划'+(checkRelations?'、复合外键、索引、JOIN':''))
    } catch {
      // Browser error details can include input values. Report the stage only.
      console.error('✗',label,'·',step)
      process.exitCode=1
    } finally { await page.close() }
  }
} finally {
  await browser.close()
  await server?.close()
}
