import {test,expect} from '@playwright/test'
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'

test.setTimeout(65000)

const button=(page,name)=>page.getByRole('button',{name,exact:true})
const list=page=>page.getByRole('list',{name:'本页仓库清单'})
const current=page=>page.locator('.side-head .truncate')
const open=async(page,path)=>{
  await button(page,'打开仓库').click()
  await page.getByRole('textbox',{name:'仓库根目录的绝对路径'}).fill(path)
  await button(page,'只读打开').click()
  await expect(page.getByRole('dialog',{name:'打开本机仓库'})).toBeHidden()
  await expect(current(page)).toHaveText(basename(path))
}
async function menu(page){
  const clear=button(page,'清空仓库清单')
  if (!await clear.isVisible()) await button(page,'仓库').click()
  await expect(clear).toBeVisible()
}
const switchTo=async(page,path)=>{
  await menu(page)
  await button(page,'切换仓库 '+path).click()
}
async function project(temp,name){
  const cwd=join(temp,name)
  await mkdir(cwd)
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe'})
  git('init','-q','--initial-branch=main')
  git('config','user.email','demo@example.invalid')
  git('config','user.name','Desk Demo')
  git('config','commit.gpgsign','false')
  await writeFile(join(cwd,'p.txt'),'first\n')
  git('add','p.txt')
  git('commit','-qm','first '+name)
  git('tag','release')
  await writeFile(join(cwd,'p.txt'),'second\n')
  git('commit','-qam','second '+name)
  git('branch','focus')
  await writeFile(join(cwd,'p.txt'),'pending\n')
  return {path:cwd,git}
}

test('恢复分支、提交、比较和工作区，删除标签后回退并提示',async({page})=>{
  const temp=await mkdtemp(join(tmpdir(),'gitdesk-recent-'))
  try {
    const a=await project(temp,'alpha'), b=await project(temp,'beta')
    await page.goto('/#view=history')
    await open(page,a.path)
    await page.locator('.ref-row').getByText('focus',{exact:true}).click()
    await expect(page.locator('.history-head strong')).toHaveText('focus')
    await page.locator('.commit-row').filter({hasText:'first alpha'}).click()
    await page.locator('.tab').filter({hasText:'比较版本'}).click()
    await page.getByRole('combobox',{name:'基准'}).fill('release')
    await page.getByRole('combobox',{name:'目标'}).fill('focus')
    await button(page,'比较').click()
    await expect(page.locator('.stats')).toContainText('1 个文件')
    await open(page,b.path)
    await page.locator('.ref-row').getByText('release',{exact:true}).click()
    await expect(page.locator('.history-head strong')).toHaveText('release')
    await page.locator('.tab').filter({hasText:'工作区'}).click()
    await expect(page.locator('.raw')).toContainText('pending')
    await switchTo(page,a.path)
    await expect(current(page)).toHaveText('alpha')
    await expect(page.getByRole('combobox',{name:'基准'})).toHaveValue('release')
    await expect(page.getByRole('combobox',{name:'目标'})).toHaveValue('focus')
    await expect(page.locator('.stats')).toContainText('1 个文件')
    await button(page,'提交历史').click()
    await expect(page.locator('.history-head strong')).toHaveText('focus')
    await expect(page.locator('.commit-row[aria-pressed=true]')).toContainText('first alpha')
    await switchTo(page,b.path)
    await expect(current(page)).toHaveText('beta')
    await expect(page.locator('.raw')).toContainText('pending')
    await button(page,'提交历史').click()
    await expect(page.locator('.history-head strong')).toHaveText('release')
    await switchTo(page,a.path)
    await expect(current(page)).toHaveText('alpha')
    await button(page,'比较版本').click()
    await expect(page.locator('.stats')).toContainText('1 个文件')
    b.git('tag','-d','release')
    await switchTo(page,b.path)
    await expect(page.getByText(/上次的分支或标签已不存在/)).toBeVisible()
    await expect(page.locator('.history-head strong')).toHaveText('全部提交')
    await expect(page.locator('.commit-row[aria-pressed=true]')).toContainText('first beta')
    a.git('tag','-d','release')
    await switchTo(page,a.path)
    await expect(page.locator('.compare-note')).toContainText('已恢复默认版本')
    await expect(page.locator('.stats')).toContainText('1 个文件')
  } finally {await rm(temp,{recursive:true,force:true})}
})

test('清单只记录成功打开的 8 个路径，搜索、移除、清空和刷新均不自动访问磁盘',async({page})=>{
  // Use a deterministic browser fixture so this history-only exercise needs no filesystem.
  const requests=[]
  await page.route('**/api/git/overview',route=>{
    const {repo}=route.request().postDataJSON()
    requests.push(repo)
    if(repo.endsWith('bad')) return route.fulfill({status:400,json:{error:'目录失效'}})
    return route.fulfill({json:{name:basename(repo),branch:'main',tip:'',refs:[],commits:[],changes:[]}})
  })
  await page.goto('/#view=history')
  for(let i=1;i<=9;i++) await open(page,'/lab/demo-'+i)
  await menu(page)
  await expect(list(page).locator('li')).toHaveCount(8)
  await expect(list(page)).not.toContainText('demo-1')
  await page.getByRole('textbox',{name:'搜索侧栏内容'}).fill('demo-3')
  await expect(list(page).locator('li')).toHaveCount(1)
  await button(page,'从清单移除 /lab/demo-3').click()
  await button(page,'清空侧栏搜索').click()
  await expect(list(page).locator('li')).toHaveCount(7)
  await button(page,'打开仓库').click()
  await page.getByRole('textbox',{name:'仓库根目录的绝对路径'}).fill('/lab/bad')
  await button(page,'只读打开').click()
  await expect(page.getByRole('alert')).toHaveText('目录失效')
  await button(page,'取消').click()
  await expect(list(page).locator('li')).toHaveCount(7)
  await button(page,'清空仓库清单').click()
  await expect(list(page).locator('li')).toHaveCount(0)
  await expect(current(page)).toHaveText('demo-9')
  await open(page,'/lab/demo-4')
  await expect(page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).resolves.not.toContain('/lab/')
  const before=requests.slice()
  await page.reload()
  await menu(page)
  await expect(list(page).locator('li')).toHaveCount(0)
  await expect(current(page)).toHaveText('order-service')
  expect(requests).toEqual(before)
})

test('切换失败和中止时不替换当前项目，迟到响应不覆盖最终选择',async({page})=>{
  let slow=false,release
  const gate = new Promise(resolve=>{ release=resolve })
  await page.route('**/api/git/overview',async route=>{
    const {repo}=route.request().postDataJSON()
    if(slow && repo==='/gone') return route.fulfill({status:400,json:{error:'目录已移走'}})
    if(slow && repo==='/slow') await gate
    await route.fulfill({json:{name:basename(repo),branch:'main',tip:'',refs:[],commits:[],changes:[]}}).catch(()=>{})
  })
  await page.goto('/#view=history')
  for(const name of ['slow','gone','other','current']) await open(page,'/'+name)
  slow=true
  await switchTo(page,'/gone')
  await expect(page.getByText(/切换失败/)).toBeVisible()
  await expect(current(page)).toHaveText('current')
  await switchTo(page,'/slow')
  await button(page,'取消切换').click()
  await expect(current(page)).toHaveText('current')
  await switchTo(page,'/slow')
  await switchTo(page,'/other')
  await expect(current(page)).toHaveText('other')
  release()
  await expect(list(page).locator('li').first()).toContainText('/other')
  await expect(current(page)).toHaveText('other')
})

test('窄屏可用键盘切换仓库，中止新路径时不进入清单',async({page})=>{
  await page.setViewportSize({width:375,height:740})
  let release
  const gate=new Promise(resolve=>{release=resolve})
  await page.route('**/api/git/overview',async route=>{
    const {repo}=route.request().postDataJSON()
    if(repo==='/cancelled') await gate
    await route.fulfill({json:{name:basename(repo),branch:'main',tip:'',refs:[],commits:[],changes:[]}}).catch(()=>{})
  })
  await page.goto('/#view=history')
  const path='/path/'+('nested/'.repeat(9))+'alpha'
  await open(page,path)
  await open(page,'/beta')
  await button(page,'打开仓库').click()
  await page.getByRole('textbox',{name:'仓库根目录的绝对路径'}).fill('/cancelled')
  await button(page,'只读打开').click()
  await expect(button(page,'正在读取…')).toBeVisible()
  await page.keyboard.press('Escape')
  release()
  await expect(current(page)).toHaveText('beta')
  await button(page,'切换侧栏').click()
  await menu(page)
  await expect(list(page).locator('li')).toHaveCount(2)
  expect(await page.locator('.tree').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await button(page,'切换仓库 '+path).press('Enter')
  await expect(current(page)).toHaveText('alpha')
  await expect(page.locator('.desk-sidebar')).toBeHidden()
})
