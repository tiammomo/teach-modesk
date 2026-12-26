import { quoteIdentifier, sqlTable } from './db.js'

// Keep identities separate from labels. In PostgreSQL both identifiers
// can contain dots, and independent schemas can reuse a table name.
export const tableId = table => JSON.stringify([table.namespace,table.name])
export const tableLabel = table => [table.namespace,table.name].filter(Boolean)
  .map(part=>part.includes('.') || part.includes('"') ? '"'+part.replaceAll('"','""')+'"' : part).join('.')
export const peerOf = (link,table) => link.from===table ? link.to : link.from
export const direction = (link,table) => link.from===link.to ? '自关联' : link.from===table ? '引用' : '被引用'

export function relationGraph(schema) {
  const tables=schema.filter(table => table.kind==='table')
  const byId=new Map(tables.map(table => [tableId(table),table]))
  const links=new Map(tables.map(table => [table,[]]))
  let count=0
  for (const from of tables) {
    const positions=new Map(from.columns.map((column,i) => [column.name,i]))
    const constraints=[...(from.foreignKeys || [])].sort((a,b) =>
      positions.get(a.columns[0])-positions.get(b.columns[0]))
    for (const {name,columns,target,targetColumns} of constraints) {
      const to=byId.get(tableId(target))
      if (!to || !columns.length || columns.length!==targetColumns.length) continue
      const link={id:count++,from,to,name,columns,targetColumns}
      links.get(from).push(link)
      if (from!==to) links.get(to).push(link)
    }
  }
  return {tables,byId,links,count}
}

export function joinSQL(engine,link) {
  const {from,to,columns,targetColumns}=link
  const quote=part => quoteIdentifier(engine,part)
  const clauses=columns.map((field,i) => 'src.'+quote(field)+' = dst.'+quote(targetColumns[i]))
  // A wide JOIN should still fit the result grid. Limit the projection only,
  // never the equality predicates that define a composite relationship.
  const projection=from.columns.length+to.columns.length<=128 ? 'src.*, dst.*' :
    columns.slice(0,64).flatMap((field,i) => ['src.'+quote(field),'dst.'+quote(targetColumns[i])]).join(', ')
  return 'SELECT '+projection+'\nFROM '+sqlTable(engine,from)+' AS src\nJOIN '+sqlTable(engine,to)+
    ' AS dst\n  ON '+clauses.join('\n AND ')+'\nLIMIT 100;'
}

export function searchTables(tables,query) {
  const term=query.trim().toLowerCase()
  if (!term) return tables.map(table => ({table,field:''}))
  const exact=[], byName=[], byField=[]
  for (const table of tables) {
    const label=tableLabel(table).toLowerCase()
    if (label===term || table.name.toLowerCase()===term) exact.push({table,field:''})
    else if (label.includes(term)) byName.push({table,field:''})
    else {
      const match=table.columns.find(column=>column.name.toLowerCase().includes(term))
      if (match) byField.push({table,field:match.name})
    }
  }
  return [...exact,...byName,...byField]
}

const header=44,row=28,padding=6
function card(table,link,side,required) {
  const limit=side==='center' ? 11 : 4
  const fields=table.columns.slice(0,limit)
  // Bring off-screen join keys into the card, without reordering a table
  // whose columns already fit. All fields remain in the inspector.
  if (table.columns.length>limit) {
    const priority=new Set(required.slice(0,limit))
    const keep=new Set(table.columns.filter(c => priority.has(c.name)))
    for (const column of table.columns) {
      if (keep.size>=limit) break
      keep.add(column)
    }
    fields.splice(0,fields.length,...table.columns.filter(c => keep.has(c)))
  }
  const extra=table.columns.length-fields.length
  return {
    table,link,side,fields,extra,width:side==='center'?246:216,
    height:header+padding*2+row*fields.length+(extra?24:0),
    keys:new Set((table.foreignKeys || []).flatMap(f => f.columns)),
    required:new Set(required),
  }
}

export function diagram(center,links,selected,field='') {
  const left=[],right=[]
  for (const link of links) (link.from===center ? right : left).push(link)
  // Render at most three constraints on each side. Selecting any other
  // constraint from the inspector brings its mapped fields onto the canvas.
  function sideCards(items,incoming) {
    const shown=items.slice(0,3)
    if (selected && !shown.includes(selected) && items.includes(selected)) shown[2]=selected
    return shown.map(link => card(incoming ? link.from : link.to,link,incoming ? 'left':'right',
      incoming ? link.columns : link.targetColumns))
  }
  const before=sideCards(left,true)
  const after=sideCards(right,false)
  const required=selected ? selected.from===center ? selected.columns : selected.targetColumns : []
  const main=card(center,null,'center',field?[field,...required]:required)
  const gap=82, stackGap=28, margin=26
  const stackHeight=items => items.reduce((sum,c) => sum+c.height,0)+Math.max(0,items.length-1)*stackGap
  const height=2*margin+Math.max(main.height,stackHeight(before),stackHeight(after))
  main.x=margin+(before.length ? 216+gap : 0)
  main.y=(height-main.height)/2
  const width=main.x+main.width+margin+(after.length ? gap+216 : 0)
  const paths=[]
  function place(items,x) {
    let y=(height-stackHeight(items))/2
    for (const item of items) {
      item.x=x
      item.y=y
      y+=item.height+stackGap
      const link=item.link
      const [from,to]=item.side==='left' ? [item,main] : [main,item]
      function port(box,column) {
        const i=box.fields.findIndex(field => field.name===column)
        return box.y+(i===-1 ? box.height-17 : header+padding+(i+0.5)*row)
      }
      // For wide keys the inspector shows every pair. Avoid overlapping
      // paths when a card only has room for one of the fields.
      for (let i=0;i<Math.min(link.columns.length,4);i++) {
        if (i && (!from.fields.some(c=>c.name===link.columns[i]) ||
                  !to.fields.some(c=>c.name===link.targetColumns[i]))) continue
        const x1=from.x+from.width,y1=port(from,link.columns[i])
        const x2=to.x,y2=port(to,link.targetColumns[i])
        const line='M '+x1+' '+y1+' C '+(x1+45)+' '+y1+', '+(x2-45)+' '+y2+', '+x2+' '+y2
        paths.push({link,x1,y1,x2,y2,line,active:link===selected})
      }
    }
  }
  place(before,margin)
  place(after,main.x+main.width+gap)
  return {width,height,main,cards:[main,...before,...after],paths:paths.sort((a,b)=>Number(a.active)-Number(b.active))}
}
