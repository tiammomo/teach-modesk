// Store parent indices instead of nested copies. This keeps search, folding
// and rendering bounded, even with large predicates or deeply nested plans.
const kinds = {
  scan: ['表扫描','逐行扫描数据。小表或命中大部分记录时很常见。若只需少数记录，可检查过滤字段和索引是否匹配。'],
  index: ['索引访问','利用索引或主键定位候选记录。检查检索条件是否覆盖了需要筛选的字段。'],
  walk: ['索引扫描','按索引顺序遍历。索引可能帮助避免排序，但仍可能读取大量条目。'],
  sort: ['排序','检查排序键和数据量。合适的索引顺序有时可以减少额外排序。'],
  temp: ['临时结构','数据库计划使用临时结构处理排序、去重或分组。是否写入磁盘取决于数据量和引擎设置。'],
  join: ['关联','检查关联键和输入行数。内侧数据可能随外侧记录重复读取。'],
  group: ['聚合','按分组键汇总记录。可检查是否能在聚合前缩小输入范围。'],
  part: ['子查询','此节点组织一组子操作。检查其输入和输出，以及是否需要重复求值。'],
  other: ['操作','请结合节点属性及其子操作查看优化器的执行策略。'],
}
export const kindTitle = kind => kinds[kind][0]
export const kindHint = kind => kinds[kind][1]

function sqliteKind(detail) {
  if (/^SEARCH /.test(detail)) return 'index'
  if (/^SCAN .*USING .*INDEX/.test(detail)) return 'walk'
  if (/^SCAN (CONSTANT|\d+ CONSTANT|\(subquery)/.test(detail)) return 'other'
  if (/^SCAN /.test(detail)) return 'scan'
  if (/TEMP B-TREE/.test(detail)) return 'temp'
  if (/SUBQUERY|CO-ROUTINE|MATERIALIZE/.test(detail)) return 'part'
  return 'other'
}
function postgresKind(type) {
  if (/^Seq Scan$/.test(type)) return 'scan'
  if (/Index|Bitmap/.test(type)) return 'index'
  if (/Join|Nested Loop/.test(type)) return 'join'
  if (/Sort/.test(type)) return 'sort'
  if (/Aggregate|Group/.test(type)) return 'group'
  if (/Subquery|CTE/.test(type)) return 'part'
  return 'other'
}
function mysqlKind(key,node) {
  if (node.access_type==='ALL') return 'scan'
  if (node.access_type==='index') return 'walk'
  if (node.key || ['range','ref','eq_ref','index_merge'].includes(node.access_type)) return 'index'
  if (node.using_temporary_table) return 'temp'
  if (node.using_filesort) return 'sort'
  if (key==='nested_loop') return 'join'
  if (key==='grouping_operation') return 'group'
  if (key==='query_block') return 'part'
  return 'other'
}

// Engine-specific attributes can nest independently of the plan tree.
// Guard them before rendering or serializing them for the search index.
function checkProperties(fields,depth=0) {
  if (depth>64) throw new Error()
  for (const value of Object.values(fields)) {
    if (value && typeof value==='object') checkProperties(value,depth+1)
  }
}

export function parsePlan(engine,data) {
  const nodes=[]
  function add(parent,kind,title,properties) {
    const depth=parent ? parent.depth+1 : 0
    if (nodes.length>=500 || depth>64) throw new Error('计划过大，请复制原始计划查看。')
    checkProperties(properties)
    const node={id:nodes.length,parent:parent?.id,depth,kind,title,properties,branch:false}
    if (parent) parent.branch=true
    nodes.push(node)
    return node
  }
  function postgres(node,parent) {
    const {Plans=[],...fields}=node
    const type=fields['Node Type']
    if (typeof type!=='string' || !type || !Array.isArray(Plans)) throw new Error()
    const title=[type,fields['Relation Name'],fields['Index Name']].filter(Boolean).join(' · ')
    const row=add(parent,postgresKind(type),title,fields)
    for (const plan of Plans) postgres(plan,row)
  }
  function mysql(key,node,parent) {
    if (!node || typeof node!=='object') return
    const children=[]
    const fields=[]
    for (const [name,value] of Object.entries(node)) {
      if (value && typeof value==='object' && name!=='cost_info' &&
          (!Array.isArray(value) || value.some(v => v && typeof v==='object'))) {
        children.push([name,value])
      } else fields.push([name,value])
    }
    const title=[node.access_type || key,node.table_name,node.key].filter(Boolean).join(' · ')
    const row=add(parent,mysqlKind(key,node),title,Object.fromEntries(fields))
    for (const [name,value] of children) {
      if (Array.isArray(value)) {
        const group=add(row,mysqlKind(name,{}),name,{})
        for (const child of value) {
          if (child && typeof child==='object' && Object.keys(child).length===1) {
            const [entry]=Object.entries(child)
            if (entry[1] && typeof entry[1]==='object') mysql(...entry,group)
            else mysql('item',child,group)
          } else mysql('item',child,group)
        }
      } else mysql(name,value,row)
    }
  }
  let raw=''
  try {
    if (engine==='sqlite' || engine==='demo') {
      raw=JSON.stringify({columns:data.columns,rows:data.rows},null,2)
      const parents=new Map()
      for (const [id,parent,,detail] of data.rows) {
        if (!Number.isInteger(id) || !Number.isInteger(parent) || parents.has(id) || typeof detail!=='string') throw new Error()
        parents.set(id,add(parents.get(parent),sqliteKind(detail),detail,{id,parent,detail}))
      }
    } else {
      raw=data.rows[0][0]
      // Avoid silently rounding large integer estimates in details and search.
      const json=JSON.parse(raw,(_,value,context) =>
        typeof value==='number' && Math.abs(value)>Number.MAX_SAFE_INTEGER
          ? context?.source ?? value : value)
      if (engine==='postgres') postgres(json[0].Plan)
      else if (json.query_block) mysql('query_block',json.query_block)
      if (!nodes.length) throw new Error()
    }
    return {nodes,raw}
  } catch {
    return {nodes:[],raw,error:'无法展开此计划，可能是格式不同或超过 500 个节点、64 层子节点。请查看原始计划。'}
  }
}

export function planRows(nodes,search,collapsed) {
  const term=search.trim().toLowerCase()
  const hidden=new Set()
  return nodes.filter(row => {
    if (term) return (kindTitle(row.kind)+' '+row.title+' '+JSON.stringify(row.properties)).toLowerCase().includes(term)
    if (hidden.has(row.parent) || collapsed.has(row.parent)) {
      hidden.add(row.id)
      return false
    }
    return true
  })
}
