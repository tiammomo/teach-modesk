// Optional real-driver smoke check. Run separately from the offline suite.
// Only two loopback PostgreSQL/MySQL fixtures with a synthetic orders table
// are supported. Keep credentials off argv, the environment and reports.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { start } from '../server/core.mjs'
import * as tool from '../server/tool.mjs'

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
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH})
let server
try {
  server=await start({tool})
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
      step='浏览器存储'
      assert.equal(await page.evaluate(password =>
        JSON.stringify([localStorage,sessionStorage]).includes(password),password),false)
      console.log('✓',label,'· TLS、结构、查询、十进制文本、执行计划')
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
