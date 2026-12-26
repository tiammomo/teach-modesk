import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handle, parseChanges } from '../server/tool.mjs'
import { graph, parseDiff } from '../src/history.mjs'
import { demoOverview } from '../src/demo.mjs'

async function setup(t) {
  const repo = await mkdtemp(join(tmpdir(), 'gitdesk case-'))
  t.after(()=>rm(repo,{recursive:true,force:true}))
  const git = (...args)=>execFileSync('git',args,{cwd:repo, encoding:'utf8',stdio:'pipe'}).trim()
  git('init','-q','--initial-branch=main')
  git('config','user.name','Demo')
  git('config','user.email','demo@example.invalid')
  git('config','commit.gpgsign','false')
  git('config','core.autocrlf','false')
  const save = (file,text)=>writeFile(join(repo,file),text)
  const query = (path,body={})=>handle({path:'/api/git/'+path,body:{repo,...body}})
  return {repo,git,save,query}
}

test('空仓的 HEAD 已有名称，首次暂存支持空格、中文和特殊路径', async t=>{
  const {save,git,query} = await setup(t)
  const empty = await query('overview')
  assert.deepEqual([empty.branch,empty.tip,empty.commits.length],['main','',0])
  const path='-支付 明细.txt'
  await save(path,'首次写入\n')
  git('add','--',path)
  const staged = await query('overview')
  assert.deepEqual(staged.changes,[{status:'A',group:'staged',path}])
  assert.match((await query('patch',{group:'staged',path})).diff,/\+首次写入/)
  git('commit','-qm','初始数据')
  const tip = git('rev-parse','HEAD')
  assert.deepEqual((await query('files',{oid:tip})).files,[{path,status:'A',group:'commit'}])
  assert.match((await query('patch',{group:'commit',oid:tip,path})).diff,/\+首次写入/)
})

test('汇总双重改动、未跟踪和冲突状态',()=>{
  assert.deepEqual(parseChanges('MM a\0UU b\0?? c\0').map(f=>f.group),['staged','work','conflict','untracked'])
})

test('浏览分支和带注释的标签，不检出、不更新索引；合并只展示第一父提交差异',async t=>{
  const {save,git,query,repo} = await setup(t)
  await save('a','one\n')
  git('add','a')
  git('commit','-qm','初始数据')
  git('tag','-a','v1','-m','首个版本')
  git('checkout','-qb','topic')
  await save('b','two\n')
  git('add','b')
  git('commit','-qm','物流')
  git('checkout','-q','main')
  await save('a','three\n')
  git('commit','-qam','支付')
  git('merge','--no-ff','topic','-m','合并')
  await save('a','four\n')
  git('add','a')
  await save('a','five\n')
  const before = await readFile(join(repo,'.git/index'))
  const first = await query('overview')
  assert.equal(first.commits[0].parents.length,2)
  assert.equal(first.commits.length,4)
  assert.deepEqual((await query('overview',{ref:'refs/heads/topic'})).commits.map(c=>c.subject),['物流','初始数据'])
  assert.equal((await query('overview',{ref:'refs/tags/v1'})).commits.length,1)
  assert.deepEqual((await query('files',{oid:first.tip})).files,[{status:'A',path:'b',group:'commit'}])
  assert.match((await query('patch',{oid:first.tip,path:'b',group:'commit'})).diff,/\+two/)
  for (const [group,content] of [['staged',/-three\n\+four/],['work',/-four\n\+five/]]) {
    assert.match((await query('patch',{group,path:'a'})).diff,content)
  }
  assert.equal(git('branch','--show-current'),'main')
  assert.deepEqual(await readFile(join(repo,'.git/index')),before)
})

test('不运行外部差异命令、过滤器和 fsmonitor；不接收任意参数或未跟踪文件读取',async t=>{
  const {repo,save,git,query} = await setup(t)
  await save('a','one\n')
  git('add','a')
  git('commit','-qm','init')
  const command = 'echo bad > triggered'
  git('config','diff.external',command)
  git('config','core.fsmonitor',command)
  git('config','filter.demo.clean',command)
  git('config','diff.demo.textconv',command)
  await save('.gitattributes','a filter=demo diff=demo\n')
  await save('a','two longer\n')
  await query('overview')
  assert.match((await query('patch',{path:'a',group:'work'})).diff,/\+two longer/)
  await assert.rejects(access(join(repo,'triggered')), {code:'ENOENT'})
  for (const [path,body] of [
    ['overview',{repo:'.'}],['files',{oid:'--output=x'}],['patch',{group:'work',path:'../a'}],
    ['overview',{ref:'--all'}],['patch',{group:'untracked',path:'a'}]
  ]) await assert.rejects(query(path,body), {status:400})
})

test('真实合并冲突显示当前分支与带标记内容的差异',async t=>{
  const {save,git,query} = await setup(t)
  await save('file','start\n')
  git('add','file')
  git('commit','-qm','init')
  git('checkout','-qb','topic')
  await save('file','theirs\n')
  git('commit','-qam','topic')
  git('checkout','-q','main')
  await save('file','ours\n')
  git('commit','-qam','main')
  assert.throws(()=>git('merge','topic'))
  const {changes} = await query('overview')
  assert.deepEqual(changes,[{group:'conflict',status:'U',path:'file'}])
  assert.match((await query('patch',changes[0])).diff,/<<<<<<< HEAD/)
  assert.deepEqual(await query('conflict',changes[0]),{ours:'ours\n',theirs:'theirs\n'})
  await assert.rejects(query('conflict',{path:'missing'}),{status:400})
  git('add','file')
  await assert.rejects(query('conflict',{path:'file'}),{status:400})
})

test('示例按可达性筛选，双亲图分出两条线；差异保留含加减号的内容和跨块行号',()=>{
  const all=graph(demoOverview().commits)
  assert.equal(all[2].at,1)
  assert.equal(all[3].at,0)
  assert.deepEqual(demoOverview('refs/heads/feat/payment-log').commits.map(c=>c.hash),['f53a9a9','23f507c','41a17b7','d9c1db3','d036b92'])
  const diff=parseDiff('--- a\n+++ b\n@@ -1 +1 @@\n---a\n+++b\n@@ -5 +5 @@\n x\n')
  assert.deepEqual([diff.added,diff.removed,diff.rows.at(-1).next],[1,1,5])
})

test('任意提交快照的双向比较、逐文件和完整导出，特殊文件名及二进制统计',async t=>{
  const {git,save,query} = await setup(t)
  const path='a\tb.ts'
  await save(path,'one\n')
  git('add','.')
  git('commit','-qm','before')
  const base=git('rev-parse','HEAD')
  await save(path,'two\nthree\n')
  await save('binary',Buffer.from([0,1,2]))
  git('add','.')
  git('commit','-qm','after')
  const oid=git('rev-parse','HEAD')
  const result=await query('compare',{base,oid})
  assert.deepEqual([result.total,result.added,result.removed,result.binary],[2,2,1,1])
  assert.deepEqual(result.files[0],{path,status:'M',group:'compare',added:2,removed:1})
  assert.match((await query('patch',{base,oid,group:'compare',path})).diff,/\+three/)
  assert.match((await query('compare',{base:oid,oid:base,download:true})).diff,/-three/)
  assert.deepEqual((await query('compare',{base:oid,oid})).files,[])
  await assert.rejects(query('compare',{base,oid:'--output=x'}),{status:400})
})

test('文件路径历史支持重命名，按提交快照追溯每行，工作区未提交内容不进入历史',async t=>{
  const {save,git,query}=await setup(t)
  const path='-订单 [1].ts'
  assert.deepEqual((await query('file-log',{path})).items,[])
  await save('old.ts','first\nsecond\nthird')
  git('add','old.ts')
  git('commit','-qm','init')
  const first=git('rev-parse','HEAD')
  git('mv','--','old.ts',path)
  git('commit','-qm','rename')
  git('config','user.name','Author Two')
  await save(path,'first\ntwo\nthird')
  git('commit','-qam','edit')
  const last=git('rev-parse','HEAD')
  await save('extra.txt','x')
  git('add','extra.txt')
  git('commit','-qm','unrelated')
  await save(path,'local\n')
  const log=await query('file-log',{path})
  assert.deepEqual(log.items.map(c=>c.status),['=','M','R','A'])
  assert.equal(log.items[2].from,'old.ts')
  assert.equal(log.items[3].path,'old.ts')
  const result=await query('file-revision',{path,oid:last})
  assert.equal(result.text,'first\ntwo\nthird')
  assert.deepEqual(result.origins.map(c=>c.hash),[first,last,first])
  assert.equal(result.commits[last].author,'Author Two')
  assert.equal(result.commits[first].path,'old.ts')
  assert.equal(result.origins[2].line,3)
  assert.equal((await query('file-revision',{path:'old.ts',oid:first})).text,'first\nsecond\nthird')
  assert.deepEqual(await query('file-revision',{path,oid:first}),{missing:true})
  git('rm','-qf','--',path)
  git('commit','-qm','removed')
  assert.equal((await query('file-log',{path})).items[0].status,'D')
})

test('历史限制路径、提交标识、文件类型、大小、行数和外部命令',async t=>{
  const {save,git,query,repo}=await setup(t)
  const {mkdir,symlink}=await import('node:fs/promises')
  await mkdir(join(repo,'nested'))
  await save('nested/a','a')
  if (process.platform!=='win32') await symlink('normal',join(repo,'link'))
  await save('binary','a\0b')
  await save('oversize','a'.repeat(262145))
  await save('too-many-lines','a\n'.repeat(2501))
  await save('empty','')
  await save('normal','ok\n')
  await save('.gitattributes','normal diff=external\n')
  git('add','.')
  git('commit','-qm','initial')
  git('config','diff.external','echo bad > ran')
  git('config','diff.external.textconv','echo bad > ran')
  const oid=git('rev-parse','HEAD')
  for (const name of ['file-log','file-revision']) {
    for (const path of ['','../x','x/../file','.git/index','/tmp/reading','C:/test','x\0y','nested',...(process.platform==='win32'?[]:['link'])]) {
      await assert.rejects(query(name,{path,oid}),{status:400})
    }
    for (const bad of ['--output=ran','HEAD','1234',null]) {
      await assert.rejects(query(name,{oid:bad,path:'normal'}),{status:400})
    }
  }
  for (const path of ['oversize','too-many-lines']) await assert.rejects(query('file-revision',{path,oid}),{status:413})
  await assert.rejects(query('file-revision',{path:'binary',oid}),{status:415})
  assert.equal((await query('file-revision',{path:'empty',oid})).text,'')
  assert.equal((await query('file-revision',{path:'normal',oid})).origins[0].hash,oid)
  assert.equal((await query('file-log',{path:'normal',oid})).items.length,1)
  await assert.rejects(access(join(repo,'ran')),{code:'ENOENT'})
})
