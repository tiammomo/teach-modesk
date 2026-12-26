import { newLayout } from './dbLayout.js'
export { csv } from './dbLayout.js'

export const engines = { demo:'SQLite', sqlite:'SQLite', postgres:'PostgreSQL', mysql:'MySQL' }

export const orders = `-- 订单明细 · 按下单时间倒序
SELECT o.order_no, c.name AS customer, c.city,
       o.amount, o.status, o.created_at
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
WHERE o.amount >= 100
ORDER BY o.created_at DESC;`
export const products = `-- 商品销量排行
SELECT product, units, revenue
FROM product_sales
ORDER BY units DESC;`
export const revenue = `-- 每日销售额
SELECT day, orders, revenue
FROM daily_sales
ORDER BY day DESC;`

export function tab(title, sql = '', table = null) {
  return { title, sql, table, original:sql, layout:newLayout(), id:crypto.randomUUID(), result:null, busy:false, error:'', pane:'result' }
}

export function quoteIdentifier(engine,part) {
  const quote = engine === 'mysql' ? '`' : '"'
  return quote+part.replaceAll(quote,quote+quote)+quote
}

export function sqlTable(engine,table) {
  return [table.namespace,table.name].filter(Boolean).map(part=>quoteIdentifier(engine,part)).join('.')
}

export function sampleSQL(engine,table) {
  const name=sqlTable(engine,table)
  return 'SELECT *\nFROM '+name+'\nLIMIT 100;'
}

export function dirty(item) {
  return item.sql !== item.original
}

export function scriptTitle(name) {
  return name.replace(/\.sql$/i, '').replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
    .trim().slice(0,100).replace(/[. ]+$/, '') || '未命名查询'
}

export async function readScript(file) {
  if (file.size > 256*1024) throw new Error('脚本超过 256 KiB，请先拆分文件。')
  let sql
  try { sql = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()) }
  catch { throw new Error('无法读取文件，请使用 UTF-8 编码的 SQL 脚本。') }
  if (sql.includes('\0')) throw new Error('脚本包含二进制内容，请使用 UTF-8 文本。')
  return {title:scriptTitle(file.name), sql:sql.replace(/\r\n?/g,'\n')}
}
