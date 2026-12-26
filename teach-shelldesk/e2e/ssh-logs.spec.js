import { test, expect } from '@playwright/test'
import { startFiles } from '../test/ssh-file-fixture.mjs'
import { start } from '../server/core.mjs'
import * as tool from '../server/tool.mjs'

const title = (scope, text) => scope.getByTitle(text, {exact:true})
const button = (scope, name) => scope.getByRole('button', {name,exact:true})
async function demo(page) {
  await page.goto('/')
  await page.locator('.ssh-file-toggle').click()
  await title(page,'logs').click()
  await title(page,'orders.log').click()
  await title(page,'打开日志阅读器').click()
  return page.getByRole('region',{name:'日志阅读器'})
}

test('演示日志保留行号、字面量高亮与复制；只把当前匹配行交给数据查看器', async ({page}) => {
  const sockets=[]
  page.on('websocket',ws=>sockets.push(ws.url()))
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}})
    window.addEventListener('desk-inspect',e=>{window.detail=e.detail})
  })
  const log=await demo(page)
  const query=log.getByLabel('搜索日志')
  const lines=log.locator('.line')
  await expect(query).toBeFocused()
  await expect(lines).toHaveCount(22)
  await button(log,'筛选 WARN').click()
  await page.keyboard.press('Control+f')
  await expect(query).toBeFocused()
  await query.fill('unknown')
  await expect(lines).toHaveCount(2)
  await expect(log.locator('mark')).toHaveCount(2)
  await expect(log.locator('.current .ln')).toHaveText('7')
  await query.press('Enter')
  await expect(log.locator('.current .ln')).toHaveText('21')
  await query.press('Shift+Enter')
  await expect(log.locator('.current .ln')).toHaveText('7')
  const raw=(await log.locator('.content').allTextContents()).join('\n')
  await title(log,'复制匹配行').click()
  await expect.poll(()=>page.evaluate(()=>window.copied)).toBe(raw)
  await button(log,'开始跟随').click()
  await expect(button(log,'暂停跟随')).toBeVisible()
  await title(log,'在数据查看器中打开匹配行').click()
  const viewer=page.getByRole('dialog',{name:'数据查看器'})
  await expect(viewer.locator('tbody')).toContainText('unknown')
  expect(await page.evaluate(()=>window.detail)).toEqual({text:raw,format:'lines',label:'日志匹配行'})
  await title(viewer,'关闭数据查看器').click()
  await expect(button(log,'开始跟随')).toBeVisible()
  await query.press('Escape')
  await expect(query).toHaveValue('')
  await query.press('Escape')
  await expect(title(page,'打开日志阅读器')).toBeFocused()
  expect(sockets).toEqual([])
})

test('演示的追加只在主动跟随后发生，页面转后台或切换窗格会暂停且不自动恢复', async ({page})=>{
  const log=await demo(page)
  const lines=log.locator('.line')
  await button(log,'开始跟随').click()
  await expect(lines).toHaveCount(24,{timeout:7000})
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true})
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(log).toContainText('已暂停')
  await page.evaluate(()=>{
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(button(log,'开始跟随')).toBeVisible()
  await button(log,'开始跟随').click()
  await expect(lines).toHaveCount(25)
  await title(page,'左右分屏').click()
  await page.locator('.ssh-pane:visible').last().locator('.xterm').click()
  await expect(button(log,'开始跟随')).toBeVisible()
  await log.getByLabel('搜索日志').focus()
  await expect(button(log,'开始跟随')).toBeVisible()
  await expect(lines).toHaveCount(25)
  await page.keyboard.press('Escape')
  await expect(log).toHaveCount(0)
})

test('晨光和深海主题在窄屏均可搜索、筛选与切换开头末尾', async ({page})=>{
  const {default:axe} = await import('axe-core')
  await page.addInitScript({content:axe.source})
  await page.setViewportSize({width:320,height:640})
  const log=await demo(page)
  const query=log.getByLabel('搜索日志')
  for (const theme of ['深海','晨光']) {
    await title(page,'终端偏好').click()
    await page.locator('.ssh-colors button').filter({hasText:theme}).click()
    await button(page,'应用设置').click()
    await title(log,'查看末尾').click()
    await expect(log.locator('footer')).toContainText('字节')
    await query.fill('404')
    await expect(log.locator('.line')).toHaveCount(2)
    await expect(title(log,'复制匹配行')).toBeInViewport()
    const issues=await log.evaluate(async el=>{
      await document.fonts.ready
      await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished))
      const violations=(await window.axe.run(el,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations
      return violations.map(v=>[v.id,v.nodes[0].target,v.nodes[0].failureSummary])
    })
    expect(issues).toEqual([])
    expect(await log.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await title(log,'回到打开时的文件预览').click()
    await expect(log).toContainText('完整预览')
    await query.clear()
  }
})

test('联查深链可打开按需加载的演示日志预览，不自动开始跟随', async ({page})=>{
  const service=await start({tool,suite:true})
  try {
    await page.goto(service.origin+'/#example-order')
    await expect(page.locator('.sf-preview pre')).toContainText('MO20261208108')
    await title(page,'打开日志阅读器').click()
    await expect(button(page,'开始跟随')).toBeVisible()
    await expect(page.locator('.sf-log')).toContainText('静态快照')
  } finally { await service.close() }
})

async function realReader(page,server) {
  await page.goto('/')
  await page.locator('.desk-tools').getByText('新建连接').click()
  const form=page.locator('dialog[open] form')
  await form.getByLabel('主机地址').fill('127.0.0.1')
  await form.getByLabel('端口').fill(String(server.port))
  await form.getByLabel('用户名').fill('demo')
  await form.getByPlaceholder('连接时输入').fill(server.password)
  await button(form,'连接').click()
  await button(page,'信任并连接').click()
  const pane=page.locator('.ssh-pane:visible')
  await expect(pane).toContainText('SSH 已连接')
  await pane.locator('.ssh-file-toggle').click()
  await title(pane,'live.log').click()
  await title(pane,'打开日志阅读器').click()
  return pane
}

test('回环 SFTP 主动尾读、检测改写和截断，取消在途跟随后释放所有通道', async ({page})=>{
  const server=await startFiles()
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  try {
    const pane=await realReader(page,server)
    const log=pane.locator('.sf-log')
    expect(server.state.channels).toBe(2)
    await expect(log).toContainText('upstream HTTP 503')
    server.records.set('live.log',Buffer.from('09:32 INFO   after rotation and a different sequence of events\n'))
    await title(log,'查看末尾').click()
    await expect(log.getByRole('alert')).toContainText('改写')
    await expect(log).toContainText('after rotation')
    server.records.set('live.log',Buffer.from('09:33 WARN   new value\n'))
    await button(log,'开始跟随').click()
    await expect(log.getByRole('alert')).toContainText('截断')
    await expect(log).toContainText('new value')
    await expect(log).not.toContainText('after rotation')
    server.state.stallOn='live.log'
    await expect.poll(()=>server.state.waiting,{timeout:7000}).toBe(1)
    await button(log,'暂停跟随').click()
    await expect.poll(()=>server.state.closed).toBe(server.state.channels)
    const count=server.state.channels
    await page.waitForTimeout(2300)
    expect(server.state.channels).toBe(count)
    expect(server.state.input).toBe('')
    expect(server.state.connections).toBe(1)
    expect(server.state.auth).toBe(1)
    expect(server.state.opens.every(item=>item.flags===1)).toBe(true)
    await button(log,'开始跟随').click()
    await expect.poll(()=>server.state.waiting).toBe(2)
    await title(pane,'断开连接').click()
    await expect(log).toHaveCount(0)
    await expect.poll(()=>server.state.closed).toBe(server.state.channels)
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/new value|live\.log|upstream|after rotation/)
    expect(errors).toEqual([])
  } finally {server.close()}
})

test('回环 SFTP 按住回车或 Esc 只执行一次操作，键盘退出后不向真实 PTY 发送字符', async ({page})=>{
  const server=await startFiles()
  async function hold(key) {
    for (let i=0;i<6;i++) await page.keyboard.down(key)
    await page.keyboard.up(key)
  }
  try {
    const pane=await realReader(page,server)
    const log=pane.locator('.sf-log')
    const toggle=pane.locator('.ssh-file-toggle')
    await button(log,'开始跟随').focus()
    await hold('Enter')
    await expect(button(log,'暂停跟随')).toBeVisible()
    await hold('Escape')
    await expect(button(log,'开始跟随')).toBeVisible()
    await hold('Escape')
    await expect(title(pane,'打开日志阅读器')).toBeFocused()
    await hold('Escape')
    await expect(pane.getByLabel('筛选当前目录')).toBeFocused()
    await hold('Escape')
    await expect(toggle).toBeFocused()
    await toggle.press('Enter')
    await title(pane,'关闭文件浏览器').focus()
    await hold('Enter')
    await expect(toggle).toBeFocused()
    await expect(pane.locator('.ssh-files')).toHaveCount(0)
    await toggle.click()
    await title(pane,'关闭文件浏览器').click()
    await expect(pane.locator('textarea')).toBeFocused()
    await hold('a')
    await expect.poll(()=>server.state.input).toBe('aaaaaa')
  } finally { server.close() }
})

test('回环 SFTP 重开日志沿用会话冷却，快照未更新时保留搜索和滚动位置', async ({page})=>{
  const server=await startFiles()
  server.records.set('live.log',Buffer.from('\uFEFF'+Array.from({length:120},(_,i)=> 'INFO 第 '+i+' 行\n').join('')))
  try {
    const pane=await realReader(page,server)
    const log=pane.locator('.sf-log')
    await title(log,'查看末尾').click()
    await expect(log.locator('footer')).toContainText('字节')
    await expect(log.getByRole('alert')).toHaveCount(0)
    await title(log,'返回文件预览').click()
    await title(pane,'打开日志阅读器').click()
    await button(log,'开始跟随').click()
    await expect(log.locator('footer')).toContainText('字节')
    await expect(log.getByRole('alert')).toHaveCount(0)
    const query=log.getByLabel('搜索日志')
    await query.fill('INFO')
    await query.press('Enter')
    await expect(log.locator('.current .ln')).toHaveText('2')
    const body=log.locator('.log-body')
    await body.evaluate(el=>{el.scrollTop=16})
    const stamp=log.locator('.stamp')
    const initial=await stamp.innerText()
    await expect(stamp).not.toHaveText(initial,{timeout:7000})
    await expect(log.locator('.current .ln')).toHaveText('2')
    expect(await body.evaluate(el=>el.scrollTop)).toBe(16)
    expect(server.state.input).toBe('')
  } finally { server.close() }
})
