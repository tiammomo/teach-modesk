const commit = (hash, parents, subject, author, date) => ({
  hash, parents:parents.split(' ').filter(Boolean),subject,author,time:'2026-12-'+date+':00+08:00'
})

const commits = [
  commit('b842a90','ee4f5b8','修正退款订单重复计入实收金额的问题','林知夏','26T11:32'),
  commit('ee4f5b8','3839aef e94b500','合并配送状态同步逻辑','周屿','26T10:15'),
  commit('e94b500','87c2096','补充已发货状态的回归测试','陈一帆','26T09:48'),
  commit('3839aef','739c811','调整订单详情的缓存过期时间','林知夏','25T18:40'),
  commit('87c2096','739c811','支持物流回调幂等更新','陈一帆','25T16:15'),
  commit('739c811','23f507c','新增按渠道汇总订单的查询','周屿','25T14:26'),
  commit('f53a9a9','23f507c','记录支付回调中的请求标识','林知夏','25T11:05'),
  commit('23f507c','41a17b7','将订单金额统一为整数分','周屿','24T17:27'),
  commit('41a17b7','d9c1db3','新增支付结果查询接口','林知夏','24T12:12'),
  commit('d9c1db3','d036b92','建立订单与客户索引','周屿','24T10:05'),
  commit('d036b92','','初始化订单服务','陈一帆','23T17:53')
]
const refs = [
  ['heads','main',0],['heads','feat/shipping',2],['heads','feat/payment-log',6],
  ['remotes','origin/main',1],['remotes','origin/feat/shipping',2],['tags','v1.4.0',5],['tags','v1.3.0',9]
].map(([type,name,index])=>({type,name,id:'refs/'+type+'/'+name, hash:commits[index].hash}))

function file(path,lines,group='commit',status='M') {
  const list = lines.split('\n')
  const a = list.filter(line=>line[0]!=='+').length
  const b = list.filter(line=>line[0]!=='-').length
  const diff = 'diff --git a/'+path+' b/'+path+'\n--- '+(status === 'A' ? '/dev/null' : 'a/'+path)+'\n+++ b/'+path+'\n@@ -'+(a?1:0)+','+a+' +1,'+b+' @@\n'+lines+'\n'
  return {path, group, status, diff}
}
const shipping = file('src/shipping.ts', ` export function onShipment(order: Order) {
+  if (order.status === 'shipping') return
   order.status = 'shipping'
 }`)
const test = file('tests/shipping.test.ts', `+it('ignores a duplicate callback', () => {
+  onShipment(order)
+  onShipment(order)
+  expect(order.status).toBe('shipping')
+})`, 'commit','A')
const rows = [
  [
    file('src/orders/summary.ts', ` import type { Order } from './types'

 export function netRevenue(orders: Order[]) {
-  const paid = orders.filter(o => o.paidAt)
-  return paid.reduce((sum, o) => sum + o.amount, 0)
+  return orders
+    .filter(o => o.paidAt && o.status !== 'refunded')
+    .reduce((sum, o) => sum + o.amount, 0)
 }

 export function countOrders(orders: Order[]) {
   return orders.length
 }`.replaceAll('\n\n','\n \n')),
    file('tests/summary.test.ts',`+it('excludes refunded orders', () => {
+  const order = { ...paidOrder, status: 'refunded' }
+  expect(netRevenue([order])).toBe(0)
+})`, 'commit','A'),
    file('docs/orders.md',` # 订单统计
-实收金额为已支付订单总额。
+实收金额剔除已退款的订单。`)
  ],
  [shipping,test], [test], [file('src/cache.ts','-export const ORDER_TTL = 1200\n+export const ORDER_TTL = 300')],
  [shipping], [file('src/queries/channel.sql','+SELECT channel, COUNT(*) FROM orders GROUP BY channel;', 'commit','A')],
  [file('src/payment.ts'," export function onPaid(request: Request) {\n+  logger.info({ requestId: request.id })\n   return confirm(request.body)\n }")],
  [file('src/orders/types.ts',' export type Order = {\n-  amount: string\n+  amount: number\n }')],
  [file('src/payment.ts',"+app.get('/orders/:id/payment', lookup)",'commit','A')],
  [file('db/index.sql','+CREATE INDEX order_customer ON orders(customer_id);','commit','A')],
  [file('README.md','+# 墨圆订单服务','commit','A')]
]
const changes = [
  file('src/cache.ts','-export const ORDER_TTL = 300\n+export const ORDER_TTL = 120','work'),
  file('tests/summary.test.ts',"+it('accepts empty orders', () => expect(netRevenue([])).toBe(0))",'staged'),
  {path:'docs/notes.md',group:'untracked',status:'?'}
]

export function demoOverview(ref) {
  const target = refs.find(r=>r.id === ref)
  const seen = new Set([target?.hash])
  const visible = commits.filter(c=>{
    if (!target) return true
    if (!seen.has(c.hash)) return false
    c.parents.forEach(x=>seen.add(x))
    return true
  })
  return {name:'order-service',branch:'main',tip:commits[0].hash,refs,commits:visible,changes}
}

export const demoFiles = oid => rows[commits.findIndex(c=>c.hash===oid)] || []

// Reconstruct each teaching snapshot from the first-parent patches. Show whole
// example files as context so comparisons work in both directions, including merges.
const before = new Map()
const operations = rows.map(list => list.map(({path,diff,status})=>{
  const lines = diff.split('\n').slice(4,-1)
  if (status!=='A') before.set(path,lines.filter(s=>s[0]!=='+').map(s=>s.slice(1)))
  return {path,lines:lines.filter(s=>s[0]!=='-').map(s=>s.slice(1))}
}))
function snapshot(oid) {
  const index = commits.findIndex(c=>c.hash===oid)
  if (index<0) throw new Error('没有匹配的示例提交。')
  const parent = commits[index].parents[0]
  const view = parent ? snapshot(parent) : new Map(before)
  for (const item of operations[index]) view.set(item.path,item.lines)
  return view
}

export function demoCompare(base,oid) {
  const left = snapshot(base), right = snapshot(oid)
  const files = []
  let added = 0, removed = 0
  for (const path of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(path) || [], b = right.get(path) || []
    let i = 0, j = 0
    while (i<a.length && i<b.length && a[i]===b[i]) i++
    if (i===a.length && i===b.length) continue
    while (i+j<a.length && i+j<b.length && a.at(-j-1)===b.at(-j-1)) j++
    const patch = [
      ...a.slice(0,i).map(s=>' '+s),
      ...a.slice(i,a.length-j).map(s=>'-'+s),
      ...b.slice(i,b.length-j).map(s=>'+'+s),
      ...b.slice(b.length-j).map(s=>' '+s)
    ]
    const item=file(path,patch.join('\n'),'compare',!left.has(path)?'A':!right.has(path)?'D':'M')
    if (item.status==='D') item.diff=item.diff.replace('+++ b/'+path,'+++ /dev/null').replace('+1,0 @@','+0,0 @@')
    item.added=b.length-i-j
    item.removed=a.length-i-j
    added+=item.added
    removed+=item.removed
    files.push(item)
  }
  return {files,added,removed,binary:0,total:files.length}
}

export function demoStage(items, {group,path}) {
  return items.map(item=>{
    if (item.group!==group || item.path!==path) return item
    if (group==='untracked') return file(path,'+# 订单服务联调记录','staged','A')
    if (group==='staged' && item.status==='A') return {path,group:'untracked',status:'?'}
    return {...item,group:group==='staged'?'work':'staged'}
  })
}

// Follow the first-parent chain of the in-memory order example. Carry unchanged
// prefixes and suffixes forward with their original author and line number.
export function demoHistory(path,oid=commits[0].hash) {
  const sequence=[]
  let selected=commits.find(c=>c.hash===oid)
  while (selected) {
    sequence.unshift(selected)
    selected=commits.find(c=>c.hash===selected.parents[0])
  }
  const records=[], authors={}
  let lines=[], origins=[]
  for (const c of sequence) {
    const content=snapshot(c.hash).get(path)
    if (!content) continue
    let i=0, j=0
    while (i<lines.length && i<content.length && lines[i]===content[i]) i++
    if (i===lines.length && i===content.length) continue
    while (j<lines.length-i && j<content.length-i && lines.at(-j-1)===content.at(-j-1)) j++
    const meta={...c,path,status:lines.length?'M':'A'}
    authors[c.hash]=meta
    records.unshift(meta)
    origins=content.map((line,k)=>k<i ? origins[k] : k>=content.length-j ?
      origins[k+lines.length-content.length] : {hash:c.hash,line:k+1})
    lines=content
  }
  if (records.length && records[0].hash!==oid) {
    records.unshift({...sequence.at(-1),path,status:'='})
  }
  const diff=lines.length ? sequence.length>1 ?
    demoCompare(sequence.at(-2).hash,oid).files.find(f=>f.path===path)?.diff || '' :
    file(path,lines.map(s=>'+'+s).join('\n'),'commit','A').diff : ''
  return {items:records,text:lines.length?lines.join('\n')+'\n':'',origins,commits:authors,diff}
}
