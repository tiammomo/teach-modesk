import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm, mkdir, symlink, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handle } from '../server/tool.mjs'

async function fixture(t) {
  const repo = await mkdtemp(join(tmpdir(),'gitdesk stage-'))
  const original = process.env.GITDESK_ALLOW_STAGE
  t.after(async ()=>{
    if (original===undefined) delete process.env.GITDESK_ALLOW_STAGE
    else process.env.GITDESK_ALLOW_STAGE=original
    await rm(repo,{recursive:true,force:true})
  })
  const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',stdio:'pipe'})
  const write=(file,data)=>writeFile(join(repo,file),data)
  const read=file=>readFile(join(repo,file),'utf8')
  const call=(name,body,session='browser')=>handle({path:'/api/git/'+name,body:{repo,...body},session})
  const prepare=(path,group='work')=>call('prepare',{path,group})
  const stage=async (path,group)=>call('stage',{...await prepare(path,group),confirm:true})
  process.env.GITDESK_ALLOW_STAGE='1'
  git('init','-q','--initial-branch=main')
  git('config','user.email','demo@example.invalid')
  git('config','user.name','Demo')
  git('config','commit.gpgsign','false')
  git('config','core.autocrlf','false')
  return {repo,git,write,read,call,prepare,stage}
}

test('默认禁用写入，仅开启值 1 可请求；确认绑定页面、路径、动作和一次性票据',async t=>{
  const {git,call,prepare,write,read} = await fixture(t)
  await write('a','new')
  for (const state of [undefined,'0','true']) {
    if (state===undefined) delete process.env.GITDESK_ALLOW_STAGE
    else process.env.GITDESK_ALLOW_STAGE=state
    assert.equal((await call('overview')).allowStage,false)
    await assert.rejects(prepare('a','untracked'),{status:405})
    await assert.rejects(call('stage',{}),{status:405})
  }
  process.env.GITDESK_ALLOW_STAGE='1'
  const action = {...await prepare('a','untracked'),confirm:true}
  for (const bad of [{path:'b'},{group:'staged'},{confirm:false},{token:'unknown'}]) {
    await assert.rejects(call('stage',{...action,...bad}),{status:409})
  }
  await assert.rejects(call('stage',action,'another browser'),{status:409})
  assert.equal(git('ls-files'),'')
  assert.deepEqual(await call('stage',action),{updated:true})
  await assert.rejects(call('stage',action),{status:409})
  assert.equal(git('show',':a'),await read('a'))
  const undo = {...await prepare('a','staged'),confirm:true}
  await call('stage',undo)
  assert.equal(git('ls-files'),'')
  assert.equal(await read('a'),'new')
})

test('特殊文件名只操作选中的路径，保留其他暂存内容和工作区、支持删除与取消',async t=>{
  const {repo,git,stage,write,read} = await fixture(t)
  await write('x[1].txt','before')
  await write('x1.txt','preserved')
  await write('-test 空格','test')
  git('add','.')
  git('commit','-qm','init')
  await write('x1.txt','another staged file')
  git('add','x1.txt')
  await write('x1.txt','another worktree edit')
  await write('x[1].txt','after')
  await stage('x[1].txt','work')
  assert.equal(git('show',':x[1].txt'),'after')
  await stage('x[1].txt','staged')
  assert.equal(git('show',':x[1].txt'),'before')
  assert.equal(await read('x[1].txt'),'after')
  assert.equal(git('show',':x1.txt'),'another staged file')
  assert.equal(await read('x1.txt'),'another worktree edit')
  await rm(join(repo,'-test 空格'))
  await stage('-test 空格','work')
  assert.equal(git('ls-files','--','-test 空格'),'')
  await stage('-test 空格','staged')
  assert.equal(git('show',':-test 空格'),'test')
  await assert.rejects(read('-test 空格'),{code:'ENOENT'})
})

test('拒绝目录、链接、嵌套仓、路径穿越及过滤器；不会触发 Git 钩子',async t=>{
  const {repo,git,write,prepare,stage} = await fixture(t)
  await mkdir(join(repo,'folder'))
  await write('folder/item','safe')
  await write('a','aa')
  await symlink(join(repo,'folder'),join(repo,'jump'),'junction')
  for (const path of ['.','..','folder','folder/','a/..','../a',repo,'.git/config','a\0','jump/item','./a','*']) {
    await assert.rejects(prepare(path,'untracked'))
  }
  git('init','-q','folder')
  await assert.rejects(prepare('folder/item','untracked'))
  await write('.gitattributes','a filter=demo\n')
  git('config','filter.demo.clean','echo bad > executed')
  await assert.rejects(prepare('a','untracked'))
  await writeFile(join(repo,'.git/hooks/post-index-change'),'#!/bin/sh\necho bad > executed\n',{mode:0o755})
  await write('b','bb')
  await stage('b','untracked')
  assert.equal(git('ls-files'),'b\n')
  await assert.rejects(access(join(repo,'executed')))
})

test('确认后文件内容、其他索引项或分支变化都会阻止操作，已有索引锁原样保留',async t=>{
  const {repo,git,call,prepare,write,read} = await fixture(t)
  await write('a','one')
  git('add','a')
  git('commit','-qm','initial')
  await write('a','two')
  await assert.rejects(call('prepare',{path:'a',group:'work',expectedDiff:'old diff'}),{status:409})
  await assert.rejects(call('prepare',{path:'a',group:'work',branch:'different-head'}),{status:409})
  const changes = [
    ()=>write('a','three'),
    async()=>{await write('b','b');git('add','b')},
    ()=>git('branch','-m','renamed'),
    ()=>write('.git/index.lock','other process')
  ]
  for (const update of changes) {
    const action={...await prepare('a'),confirm:true}
    await update()
    await assert.rejects(call('stage',action),{status:409})
    assert.equal(git('show',':a'),'one')
  }
  assert.equal(await read('.git/index.lock'),'other process')
  await rm(join(repo,'.git/index.lock'))
})
