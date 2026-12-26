// Stage a single explicitly confirmed file in a temporary index. Only publish it
// while holding Git's lock, after checking the original snapshot and every other entry.
import { randomBytes, createHash } from 'node:crypto'
import { lstat, open, readFile, mkdtemp, writeFile, rename, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const tickets = new Map()
const error = (message,status=409) => Object.assign(new Error(message),{status})
const stale = () => error('文件、分支或暂存区已变化，请刷新工作区并重新确认。')
const regular = /^100(?:644|755) /
const digest = buffer => createHash('sha256').update(buffer).digest('hex')
const maxSize = 8*1024*1024
export const stagingEnabled = () => process.env.GITDESK_ALLOW_STAGE === '1'

function validate(path, group) {
  if (typeof path !== 'string' || !path || path.length > 2048 ||
      /[\0-\x1f\x7f\uFFFD\\:\u202a-\u202e\u2066-\u2069]/u.test(path) ||
      path.split('/').some(p=>!p || p==='.' || p==='..' || /^\.git$/i.test(p) || /[. ]$/.test(p)) ||
      !['work','staged','untracked'].includes(group)) throw error('只能操作单个常规文件。',400)
}
const maybeStat = name => lstat(name).catch(err=>{ if (err.code!=='ENOENT') throw err })
async function readRegular(file, limit) {
  const stat = await maybeStat(file)
  if (!stat) return null
  if (!stat.isFile() || stat.size > limit || stat.nlink !== 1)
    throw error('仅支持小型常规文件，不支持链接或目录。')
  const buffer = await readFile(file)
  if (buffer.length !== stat.size) throw stale()
  return {buffer,mode:stat.mode,stamp:[stat.dev,stat.ino,stat.mtimeMs,stat.ctimeMs,digest(buffer)]}
}
async function indexDir({cwd,git}) {
  const directory = join(cwd,'.git')
  if (!(await lstat(directory)).isDirectory() ||
      !(await lstat(join(directory,'objects'))).isDirectory() ||
      (await realpath((await git(['rev-parse','--show-toplevel'])).trimEnd())) !== cwd ||
      (await git(['rev-parse','--absolute-git-dir'])).trimEnd().replaceAll('\\','/') !== directory.replaceAll('\\','/') ||
      (await git(['rev-parse','--shared-index-path'])).trim() ||
      (await git(['config','--bool','--get','core.sparsecheckout'], {optional:true})).trim()==='true') {
    throw error('暂存仅支持使用独立 .git 目录和普通索引的完整工作区。')
  }
  return directory
}

async function snapshot(source,path,group,indexFile) {
  const {cwd,git} = source
  const parts = path.split('/')
  let directory = cwd
  for (const component of parts.slice(0,-1)) {
    directory = join(directory,component)
    const info = await maybeStat(directory)
    if (!info) break
    if (!info.isDirectory() || (await maybeStat(join(directory,'.git')))) throw error('不能通过链接或嵌套仓库操作文件。')
  }
  const [head,branch,index,status,working,attrs] = await Promise.all([
    git(['rev-parse','--verify','--quiet','HEAD'], {optional:true}),
    git(['symbolic-ref','--quiet','HEAD'], {optional:true}),
    readRegular(indexFile,32*1024*1024),
    git(['status','--porcelain=v1','-z','--untracked-files=all','--ignore-submodules=all','--no-renames','--',path]),
    readRegular(join(cwd,path),maxSize),
    git(['check-attr','-z','filter','--',path])
  ])
  if (!['unspecified','unset'].includes(attrs.split('\0')[2])) throw error('文件使用 Git 过滤器，请在终端操作。')
  const xy=status.slice(0,2)
  if (status.slice(3)!==path+'\0' || !/^(?:\?\?|[ MAD][ MD])$/.test(xy) ||
      xy==='DD' || xy==='AA' || (group==='untracked' ? xy!=='??' : !/[MAD]/.test(xy[group==='staged'?0:1])) ||
      (!working && !xy.includes('D'))) throw stale()
  const state = JSON.stringify([cwd,head,branch,index?.stamp,working?.stamp,working?.mode,status])
  return {state,index,working,xy}
}

async function preview(source,body,session,patch) {
  const {path,group} = body
  validate(path,group)
  const indexFile = join(await indexDir(source),'index')
  const {state,working,xy} = await snapshot(source,path,group,indexFile)
  if (body.expectedDiff!==undefined && group!=='untracked' &&
      (await patch(source.git,{path,group})).diff!==body.expectedDiff) throw stale()
  if (body.branch!==undefined) {
    const branch=(await source.git(['symbolic-ref','--quiet','--short','HEAD'],{optional:true})).trim() || '分离头指针'
    if (branch!==body.branch) throw stale()
  }
  const token = randomBytes(24).toString('hex')
  const expires = Date.now()+90_000
  for (const [key,value] of tickets) if (value.expires<Date.now()) tickets.delete(key)
  if (tickets.size>=128) tickets.delete(tickets.keys().next().value)
  tickets.set(token,{session,state,path,group,expires})
  const sample = working?.buffer.subarray(0,4096)
  return {token,path,group,status:xy,bytes:working?.buffer.length,
    sample:group==='untracked' && !sample?.includes(0) ? sample?.toString('utf8') : undefined}
}

function entries(text,path) {
  if (text.includes('\uFFFD')) throw error('索引包含非 UTF-8 文件名，请使用终端。')
  const all=text.split('\0').filter(Boolean)
  const target=all.filter(line=>line.slice(line.indexOf('\t')+1)===path)
  if (target.length>1 || target.some(line=>!regular.test(line) || !line.includes(' 0\t')))
    throw error('不支持冲突文件、链接或子模块。')
  return {target:target[0],other:all.filter(line=>line!==target[0]).join('\0')}
}

async function buildIndex({git}, temp, {index,xy}, path, group) {
  const copy = join(temp,'index')
  if (index) await writeFile(copy,index.buffer,{mode:0o600})
  const run = argv => git(argv,{indexFile:copy, maxBuffer:16*1024*1024})
  const list = async()=>entries(await run(['ls-files','--stage','-z']),path)
  const before=await list()
  if (group==='staged') {
    // reset with a literal pathspec only updates the temporary index, including on unborn HEAD.
    await run(['reset','--quiet','--no-refresh','--',path])
  } else {
    // A new index file has a newer mtime than the source. Force a content check
    // on tracked edits even when size and coarse filesystem timestamps still match.
    await run(['add',...(xy[1]==='M'?['--renormalize']:[]),'--',path])
  }
  const after=await list()
  if (before.other!==after.other || before.target===after.target) throw error('不能准确限定为一个文件，已停止更新索引。')
  return readFile(copy)
}

async function confirm(source, body, session) {
  const {token,path,group}=body
  const ticket = tickets.get(token)
  if (!ticket || ticket.expires<Date.now() || ticket.path!==path || ticket.group!==group ||
      ticket.session!==session || body.confirm!==true) throw error('确认已失效，请重新检查文件。')
  tickets.delete(token)
  const directory = await indexDir(source)
  const indexFile = join(directory,'index')
  const lockFile = indexFile+'.lock'
  const lock = await open(lockFile,'wx',0o600).catch(()=>{ throw error('索引被其他任务占用或不可写，请稍后刷新。') })
  let temp, published = false
  try {
    const snapshotBefore = await snapshot(source,path,group,indexFile)
    const {index} = snapshotBefore
    if (snapshotBefore.state!==ticket.state) throw stale()
    temp = await mkdtemp(join(tmpdir(),'gitdesk-stage-'))
    const updated = await buildIndex(source,temp,snapshotBefore,path,group)
    await lock.writeFile(updated)
    if (index) await lock.chmod(index.mode & 0o777)
    await lock.sync()
    await lock.close()
    if ((await snapshot(source,path,group,indexFile)).state!==ticket.state) throw stale()
    await rename(lockFile,indexFile)
    published=true
    return {updated:true}
  } finally {
    await lock.close().catch(()=>{})
    if (!published) await rm(lockFile,{force:true})
    if (temp) await rm(temp,{recursive:true,force:true}).catch(()=>{})
  }
}

export async function stage(source,{body,path,session,patch}) {
  if (!stagingEnabled() || !session) throw error('此服务未启用暂存。',405)
  return path==='/api/git/prepare' ? preview(source,body,session,patch) : confirm(source,body,session)
}
