const bad = message => Object.assign(new Error(message), {status:400})

export function comparisonArgs(base,oid) {
  if (![base,oid].every(s=>typeof s==='string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s))) {
    throw bad('需要两个完整的提交标识。')
  }
  return [base+'^{commit}',oid+'^{commit}']
}

export async function compare(git,{base,oid,download},flags) {
  const args = ['diff',...flags,...comparisonArgs(base,oid)]
  if (download===true) {
    const diff = await git([...args,'--'])
    if (diff.includes('\uFFFD')) throw bad('差异含非 UTF-8 内容，请在终端导出。')
    return {diff}
  }
  const [names,stats] = await Promise.all(['--name-status','--numstat'].map(format=>
    git([...args,format,'-z','--'])
  ))
  const labels = names.split('\0')
  const counts = stats.split('\0')
  const files = []
  let added = 0, removed = 0, binary = 0
  for (let i=0; i<counts.length-1; i++) {
    const match = counts[i].match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/)
    if (!match || labels[2*i+1]!==match[3]) throw bad('无法关联变更数量，请在终端核对。')
    const file = {status:labels[2*i],path:match[3],group:'compare'}
    if (match[1]==='-') binary++
    else {
      file.added = Number(match[1])
      file.removed = Number(match[2])
      added += file.added
      removed += file.removed
    }
    files.push(file)
  }
  return {files:files.slice(0,500),more:files.length>500,total:files.length,added,removed,binary}
}
