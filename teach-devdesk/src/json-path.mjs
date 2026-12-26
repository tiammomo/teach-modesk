// Path resolution never evaluates JavaScript. Numeric array indices are ordinary pointer tokens.
export function pathOf(rows,id,style='pointer') {
  const chunks=[]
  while (id!==0) {
    const {parent,key}=rows[id]
    if (style==='pointer') chunks.push('/'+key.replaceAll('~','~0').replaceAll('/','~1'))
    else if (rows[parent].type==='array') chunks.push('['+key+']')
    else if (/^[a-zA-Z_$][a-zA-Z_$0-9]*$/.test(key)) chunks.push('.'+key)
    else chunks.push('['+JSON.stringify(key)+']')
    id=parent
  }
  return (style==='pointer'?'':'$')+chunks.reverse().join('')
}

function segments(path) {
  if (path==='') return []
  if (path.startsWith('/')) {
    if (/~(?![01])/.test(path)) throw new Error('JSON Pointer 中 ~ 必须写为 ~0，/ 必须写为 ~1。')
    return path.slice(1).split('/').map(part=>part.replaceAll('~1','/').replaceAll('~0','~'))
  }
  if (!path.startsWith('$')) throw new Error('路径应以 $ 或 / 开头。')
  const names=[]
  const token=/\.([A-Za-z_$][A-Za-z0-9_$]*)|\[(0|[1-9]\d*|"(?:[^"\\]|\\.)*")\]/y
  for (let i=1;i<path.length;) {
    token.lastIndex=i
    const match=token.exec(path)
    if (!match) throw new Error('第 '+(i+1)+' 个字符附近存在无效的路径。')
    i=token.lastIndex
    names.push(match[1] ?? (match[2].startsWith('"') ? JSON.parse(match[2]) : match[2]))
  }
  return names
}

export function resolvePath(rows,path) {
  let id=0
  for (const name of segments(path)) {
    id=rows[id].children.find(item=>rows[item].key===name)
    if (id===undefined) throw new Error('此路径没有对应的节点。')
  }
  return id
}
