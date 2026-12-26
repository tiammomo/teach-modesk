import { history, revision } from './file-history.mjs'
import { compare, comparisonArgs } from './compare.mjs'
import { stage, stagingEnabled } from './stage.mjs'
import { execFile } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const hash = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const statusNames = ['work', 'staged', 'conflict']
const args = [
  '--no-pager', '--no-optional-locks', '--no-replace-objects', '--literal-pathspecs',
  '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.splitIndex=false', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'log.showSignature=false', '-c', 'color.ui=false',
  '-c', 'submodule.recurse=false', '-c', 'diff.submodule=short', '-c', 'core.quotePath=false'
]
const safeDiff = ['--no-color','--no-ext-diff','--no-textconv','--no-renames','--ignore-submodules=all']
const fail = (message, status = 400) => Object.assign(new Error(message), {status})
const nul = result => result.split('\0').filter(Boolean)

async function reader(path, signal) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw fail('请输入仓库根目录的绝对路径。')
  let cwd
  try {
    cwd = await realpath(path)
    await stat(cwd + '/.git')
  } catch {
    throw fail('找不到 .git，请检查目录、读取权限与运行环境。')
  }
  // Ignore inherited GIT_DIR, helper settings, credential prompts and user filter drivers.
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    GIT_TERMINAL_PROMPT:'0', GIT_ALLOW_PROTOCOL:'', GIT_NO_LAZY_FETCH:'1',
    GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:process.platform === 'win32' ? 'NUL' : '/dev/null',
    LC_ALL:'C'
  }
  const config = [...args]
  async function git(argv, {optional = false, indexFile, maxBuffer = 2 * 1024 * 1024} = {}) {
    try {
      const result = await exec('git', [...config, ...argv], {
        cwd, env:indexFile ? {...env,GIT_INDEX_FILE:indexFile} : env, signal, timeout: 10000, maxBuffer, windowsHide:true
      })
      return result.stdout
    } catch (error) {
      if (optional && error.code === 1) return ''
      if (error.code === 'ENOENT') throw fail('无法运行 Git。请检查 Git 安装和仓库路径。')
      if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw fail('结果过大，请在本机终端查看。',413)
      if (error.killed) throw fail('Git 读取超时或已被取消。',408)
      throw fail('Git 读取失败，请检查仓库权限、引用和本地对象是否完整。')
    }
  }
  if ((await git(['rev-parse','--is-inside-work-tree'])).trim() !== 'true' ||
      (await git(['rev-parse','--show-prefix'])) !== '\n') throw fail('需要普通 Git 工作区的根目录。')
  // status and diff may invoke a clean filter even though neither writes the worktree.
  const keys = await git(['config','--null','--name-only','--get-regexp','^filter\\.'], {optional:true})
  for (const driver of new Set(nul(keys).map(k=>k.slice(0,k.lastIndexOf('.'))))) {
    if (config.length > 500 || !/^filter\.[\w.-]+$/.test(driver)) throw fail('仓库过滤器配置超出支持范围。')
    config.push('-c',driver+'.clean=', '-c',driver+'.process=', '-c',driver+'.required=false')
  }
  return {git, cwd}
}

export function parseChanges(text) {
  const entries = []
  for (const record of nul(text)) {
    const xy = record.slice(0,2), path = record.slice(3)
    if (xy === '??') entries.push({path, group:'untracked', status:'?'})
    else if (['DD','AU','UD','UA','DU','AA','UU'].includes(xy)) entries.push({path, group:'conflict',status:'U'})
    else {
      if (xy[0] !== ' ') entries.push({path,group:'staged',status:xy[0]})
      if (xy[1] !== ' ') entries.push({path,group:'work',status:xy[1]})
    }
  }
  return entries
}

async function overview({git,cwd}, ref) {
  const [heads,branch,tip,status] = await Promise.all([
    git(['for-each-ref','--format=%(refname)%00%(objectname)%00%(*objectname)','--sort=-committerdate','refs/heads','refs/remotes','refs/tags']),
    git(['symbolic-ref','--quiet','--short','HEAD'], {optional:true}),
    git(['rev-parse','--verify','--quiet','HEAD'], {optional:true}),
    git(['status','--porcelain=v1','-z',stagingEnabled() ? '--untracked-files=all' : '--untracked-files=normal','--ignore-submodules=all','--no-renames'])
  ])
  const refs = heads.trim().split('\n').filter(Boolean).map(row => {
    const [id,oid,peeled] = row.split('\0')
    const [,type,...name] = id.split('/')
    return {id,type,name:name.join('/'),hash:peeled||oid}
  })
  const focus = refs.find(item => item.id === ref)
  if (ref && !focus) throw fail('找不到该引用，请返回全部提交。')
  const revisions = focus ? [focus.hash] : ['--branches','--remotes','--tags', ...(tip ? ['HEAD'] : [])]
  const log = await git(['log','--topo-order','-n','201','-z','--format=%H%x00%P%x00%an%x00%aI%x00%s',...revisions,'--'])
  const fields = log.split('\0')
  const commits = []
  for (let i=0; i+4<fields.length; i+=5) {
    const [hash, parents, author, time, subject] = fields.slice(i,i+5)
    commits.push({hash,parents:parents.split(' ').filter(Boolean),author,time,subject})
  }
  const changes = parseChanges(status)
  return {
    name:basename(cwd), branch:branch.trim() || '分离头指针', tip:tip.trim(),
    refs, allowStage:stagingEnabled(), commits:commits.slice(0,200), more:commits.length>200,
    changes:changes.slice(0,500), moreChanges:changes.length>500
  }
}

function commitArgs(oid) {
  if (typeof oid !== 'string' || !hash.test(oid)) throw fail('无效的提交标识。')
  return ['show','--format=', '--diff-merges=first-parent','--root',...safeDiff,oid+'^{commit}']
}

async function commitFiles(git, oid) {
  const parts = nul(await git([...commitArgs(oid),'--name-status','-z','--']))
  const files = []
  for (let i=0;i+1<parts.length;i+=2) files.push({status:parts[i],path:parts[i+1],group:'commit'})
  return {files:files.slice(0,500), more:files.length>500}
}

function requireFile(path) {
  if (typeof path !== 'string' || !path || /[\0]/.test(path) || isAbsolute(path) ||
      path.split(/[\\/]/).some(p => p === '..' || p === '.git' || p === '.')) throw fail('无效的文件路径。')
}

async function conflict(git, path) {
  requireFile(path)
  // Only expose the two regular blobs Git actually recorded for this unmerged path.
  const stages = new Map()
  for (const entry of nul(await git(['ls-files','--unmerged','-z','--',path]))) {
    const tab = entry.indexOf('\t')
    if (entry.slice(tab+1) !== path) continue
    const [mode,oid,stage] = entry.slice(0,tab).split(' ')
    if (/^100(?:644|755)$/.test(mode) && hash.test(oid)) stages.set(stage,oid)
  }
  if (!stages.has('2') || !stages.has('3')) throw fail('需要双方均有普通文件的内容冲突。请刷新工作区或在本机处理。')
  const [ours,theirs] = await Promise.all(['2','3'].map(stage =>
    git(['cat-file','blob',stages.get(stage)],{maxBuffer:256*1024})))
  if ([ours,theirs].some(text=>/[\0\uFFFD]/.test(text))) throw fail('仅支持可读的 UTF-8 文本冲突。')
  return {ours,theirs}
}

async function patch(git,{oid,base,group,path}) {
  requireFile(path)
  if (![...statusNames,'commit','compare'].includes(group)) throw fail('无效的比较方式。')
  const argv = group === 'commit' ? commitArgs(oid) : ['diff',...safeDiff]
  if (group === 'compare') argv.push(...comparisonArgs(base,oid))
  if (group === 'staged') argv.push('--cached')
  if (group === 'conflict') argv.push('--ours')
  const diff = await git([...argv,'--',path],{maxBuffer:512*1024})
  return {diff}
}

export async function handle({path,body,signal,session}) {
  if (!['/api/git/overview','/api/git/files','/api/git/patch','/api/git/conflict','/api/git/prepare','/api/git/stage','/api/git/compare','/api/git/file-log','/api/git/file-revision'].includes(path)) return
  const source = await reader(body.repo, signal)
  if (path === '/api/git/prepare' || path === '/api/git/stage') return stage(source,{path,body,session,patch})
  if (path === '/api/git/file-log') return history(source.git,body)
  if (path === '/api/git/file-revision') return revision(source.git,body)
  if (path === '/api/git/overview') return overview(source,body.ref)
  if (path === '/api/git/compare') return compare(source.git,body,safeDiff)
  if (path === '/api/git/files') return commitFiles(source.git,body.oid)
  if (path === '/api/git/conflict') return conflict(source.git,body.path)
  return patch(source.git,body)
}
