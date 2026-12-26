// Read only committed objects. Neither endpoint uses a local filename as a blob
// locator, and both pin worktree requests to a resolved HEAD for the entire read.
const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const byline = '%H%x00%an%x00%aI%x00%s'
const fail = (message,status=400) => Object.assign(new Error(message),{status})

function validatePath(path) {
  if (typeof path!=='string' || !path || path.length>4096 || /[\\\0\r\n\uFFFD]/.test(path) ||
      path.split('/').some(p=>!p || p==='.' || p==='..' || /^\.git$/i.test(p)) || /^[A-Za-z]:/.test(path))
    throw fail('请选择仓库内的普通文件。')
}
function validateOid(oid) {
  if (typeof oid!=='string' || !oidPattern.test(oid)) throw fail('需要完整的提交标识。')
}

function parseLog(text) {
  // Git terminates the four commit fields with NUL. A rename carries two paths,
  // also NUL-terminated. Only the new name exists at the selected revision.
  const fields=text.split('\0'), records=[]
  for (let i=0;i<fields.length-1;) {
    const [hash,author,time,subject]=fields.slice(i,i+4)
    if (!oidPattern.test(hash)) throw fail('无法识别文件历史。')
    i+=4
    while (i<fields.length-1 && !oidPattern.test(fields[i])) {
      const status=fields[i++].trim()
      if (!status) continue
      if (!/^[ADMTRC]\d*$/.test(status)) throw fail('无法识别文件改动。')
      const from=/^[RC]/.test(status) ? fields[i++] : undefined
      const path=fields[i++]
      if (path) records.push({hash,author,time,subject,status:status[0],path,from})
    }
  }
  return records
}

export async function history(git,{path,oid}) {
  validatePath(path)
  if (oid===undefined) {
    oid=(await git(['rev-parse','--verify','--quiet','HEAD'],{optional:true})).trim()
    if (!oid) return {items:[],more:false}
  }
  validateOid(oid)
  const at=oid+'^{commit}'
  const tree=await git(['ls-tree','-z',at,'--',path])
  if (tree && (!/^100(?:644|755) blob /.test(tree) || tree.slice(tree.indexOf('\t')+1,-1)!==path))
    throw fail('仅支持已提交的普通文件。')
  const log=await git(['log','--follow','--find-renames','--no-ext-diff','--no-textconv',
    '-n','101','--format='+byline,'--name-status','-z',at,'--',path])
  const items=parseLog(log)
  if (tree && items[0]?.hash!==oid) {
    const [hash,author,time,subject]=(await git(['log','--no-walk','--format=format:'+byline,at,'--'])).split('\0')
    items.unshift({hash,author,time,subject,path,status:'='})
  }
  return {items:items.slice(0,100),more:items.length>100}
}

function decodePath(name) {
  if (!name.startsWith('"')) return name
  try {return JSON.parse(name)} catch {return null}
}

function origins(output,lines) {
  const commits = new Map(), info=[]
  let current
  for (const line of output.split('\n')) {
    if (line.startsWith('\t')) {
      if (!current || current.n!==info.length+1 || line.slice(1)!==lines[info.length])
        throw fail('逐行记录与所选版本不匹配。')
      info.push({hash:current.hash,line:current.line})
      current=null
      continue
    }
    const header = line.match(/^([a-f0-9]{40}|[a-f0-9]{64}) (\d+) (\d+)(?: \d+)?$/)
    if (header) {
      const hash=header[1]
      if (!commits.has(hash)) commits.set(hash,{hash})
      current={hash,line:Number(header[2]),n:Number(header[3]),meta:commits.get(hash)}
    } else if (current) {
      const {meta}=current
      if (line.startsWith('author ')) meta.author=line.slice(7)
      if (line.startsWith('summary ')) meta.subject=line.slice(8)
      if (line.startsWith('author-time ')) {
        const stamp = Number(line.slice(12))*1000
        if (Number.isFinite(stamp) && Math.abs(stamp)<=8640000000000000) meta.time=new Date(stamp).toISOString()
      }
      if (line.startsWith('filename ')) meta.path=decodePath(line.slice(9))
    }
  }
  if (lines.length!==info.length) throw fail('无法读取所有行的来源。')
  return {origins:info,commits:Object.fromEntries(commits)}
}

export async function revision(git,{path,oid}) {
  validatePath(path)
  validateOid(oid)
  const at=oid+'^{commit}'
  const entry=await git(['ls-tree','-l','-z',at,'--',path])
  if (!entry) return {missing:true}
  const tab=entry.indexOf('\t')
  const [mode,type,blob,size]=entry.slice(0,tab).trim().split(/\s+/)
  if (entry.slice(tab+1,-1)!==path || !/^100(?:644|755)$/.test(mode) ||
      type!=='blob' || !oidPattern.test(blob)) throw fail('仅支持已提交的普通文件。')
  if (!Number.isSafeInteger(Number(size)) || Number(size)>256*1024) throw fail('文件超过 256 KiB，请在本机查看。',413)
  const text=await git(['cat-file','blob',blob],{maxBuffer:256*1024})
  if (/[\0\uFFFD]/.test(text)) throw fail('文件为二进制或非 UTF-8 文本，无法逐行预览。',415)
  const lines=text ? text.replace(/\n$/,'').split('\n') : []
  if (lines.length>2500) throw fail('文件超过 2500 行，请在本机查看。',413)
  if (!lines.length) return {text,origins:[],commits:{}}
  try {
    const result=await git(['blame','--porcelain','--no-textconv','--encoding=UTF-8',at,'--',path])
    return {text,...origins(result,lines)}
  } catch {
    return {text,origins:[],commits:{},warning:'缺少完整的逐行记录，当前展示原始文件。'}
  }
}
