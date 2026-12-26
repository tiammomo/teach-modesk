import Papa from 'papaparse'
import { parseTree } from 'jsonc-parser'

export const maxRows = 5000
export const maxColumns = 100
export const maxCells = 50000
export const fileLimit = 4 * 1024 * 1024

export function checkSize(rows, columns) {
  if (rows > maxRows || columns > maxColumns || rows * columns > maxCells) {
    throw new Error('表格上限为 5000 条记录、100 列和 5 万个数据单元格。请按批次导入。')
  }
}

// XLSX shared strings can expand into far more text than the file itself.
export function checkedTable(columns, rows, name = '数据', budget = {remaining: 8 * 1024 ** 2}) {
  checkSize(rows.length, columns.length)
  if (!columns.length || columns.some(c => typeof c !== 'string' || !c.trim() || c.length > 256) ||
      new Set(columns).size !== columns.length) {
    throw new Error('请使用非空、唯一的首行文本表头，每列名称最多 256 个字符。')
  }
  for (const row of rows) {
    if (row.length !== columns.length) throw new Error('数据行的列数与表头不一致。')
    for (const x of row) {
      if (x !== null && !['string','number','boolean'].includes(typeof x)) throw new Error('仅支持扁平表格，请先展开嵌套数据。')
      if (typeof x === 'number' && (!Number.isFinite(x) || (Number.isInteger(x) && !Number.isSafeInteger(x)))) {
        throw new Error('数字超出可转换范围，长编号请保留为文本。')
      }
      if (typeof x === 'string') {
        if (x.length > 32767) throw new Error('单个单元格不能超过 32767 个字符。')
        budget.remaining -= x.length
        if (budget.remaining < 0) throw new Error('表格的文本总量过大，请拆分后再导入。')
      }
    }
  }
  return { name, columns, rows }
}

export function parseTable(text, ext) {
  text = text.replace(/^\uFEFF/, '')
  if (text.includes('\0')) throw new Error('检测到空字节，请使用 UTF-8 文本。')
  if (ext === 'csv') {
    const {data, errors} = Papa.parse(text, {delimiter:',', dynamicTyping:false, preview:maxRows + 3})
    if (errors.length || !data.length) throw new Error('无法解析 CSV，请检查引号和分隔符。')
    if (/[\r\n]$/.test(text)) data.pop()
    return checkedTable(data.shift() || [], data)
  }
  let records
  try { records = JSON.parse(text) } catch { throw new Error('JSON 语法错误，请先用 JSON 格式化检查。') }
  if (!Array.isArray(records) || !records.length || records.some(r=>r===null || Array.isArray(r) || typeof r !== 'object')) {
    throw new Error('请使用非空 JSON 对象数组，每个对象表示一条记录。')
  }
  const fields = new Set()
  for (const row of records) {
    for (const key of Object.keys(row)) fields.add(key)
    checkSize(records.length,fields.size)
  }
  const columns = [...fields]
  const rows = records.map(row=>columns.map(key=>Object.hasOwn(row,key) ? row[key] : null))
  const table = checkedTable(columns,rows)
  const tree = parseTree(text)
  if (tree.children.some((node,i)=>node.children.length !== Object.keys(records[i]).length)) {
    throw new Error('JSON 行中存在重复的字段名。')
  }
  return table
}

export function csvText(columns, rows) {
  return Papa.unparse([columns,...rows], {newline:'\r\n',escapeFormulae:/^\s*[=+@\-\t\r]/})
}

export function jsonText(columns, rows) {
  const keyCost = columns.reduce((n,c)=>n+JSON.stringify(c).length,0)
  if (keyCost * rows.length > 8 * 1024 ** 2) throw new Error('列名在 JSON 中展开后过长，请减少列或缩小范围。')
  return JSON.stringify(rows.map(row => Object.fromEntries(columns.map((c,i)=>[c,row[i]]))), null, 2)
}

export function matchRows(rows, indices, filter, sort) {
  const word = filter.trim().toLowerCase()
  const result = word ? rows.filter(row=>indices.some(i=>String(row[i] ?? '').toLowerCase().includes(word))) : rows
  if (!sort) return result
  const {index, direction} = sort
  const collator = new Intl.Collator('zh-CN',{numeric:true})
  return [...result].sort((a,b) => {
    const x = a[index], y = b[index]
    if (x === null || y === null) return (x===null) - (y===null)
    return direction * (typeof x === 'number' && typeof y === 'number' ? x-y : collator.compare(String(x), String(y)))
  })
}

export const presets = {orders:'订单', products:'商品', events:'接口日志'}

// Keep the default workbook aligned with the same five orders in ApiDesk.
const lessonOrders = [
  ['杭州',599,'completed','微信小程序'],
  ['上海',1299,'shipping','天猫'],
  ['南京',247.9,'completed','京东'],
  ['北京',86,'pending','微信小程序'],
  ['成都',128.8,'completed','天猫']
]

// Deterministic teaching data. A stable seed lets an entire class repeat the same exercise.
export function sampleTable(kind, count, seed) {
  if (!Object.hasOwn(presets,kind) || !Number.isInteger(count) || count < 1 || count > 1000 ||
      !Number.isInteger(seed) || seed < 1 || seed > 999999) throw new Error('请输入 1–1000 条记录，种子为 1–999999 的整数。')
  let state = seed
  const next = () => (state = state * 16807 % 2147483647) / 2147483647
  const num = (n) => Math.floor(next() * n)
  const pick = a => a[num(a.length)]
  const seq = i => String(i+1).padStart(4,'0')
  const time = i => new Date(Date.UTC(2026,11,8,7,30,0) + i * 7000 + num(1000)).toISOString()
  const columns = {
    orders:['order_no','city','amount','status','channel','created_at'],
    products:['sku','name','category','price','stock','available'],
    events:['time','request_id','method','path','status','duration_ms']
  }[kind]
  const products = [['机械键盘','外设'],['无线鼠标','外设'],['桌面支架','办公'],['数据线','配件'],['显示屏','显示设备']]
  const rows = Array.from({length:count},(_,i)=>{
    const order = 'MO20261208' + String(108 + i)
    if (kind === 'orders' && seed === 108 && i < lessonOrders.length) {
      return [order,...lessonOrders[i],new Date(Date.UTC(2026,11,8,7,30,0) + i * 7000).toISOString()]
    }
    if (kind === 'orders') return [order,pick(['杭州','上海','北京','成都','南京']), (1000+num(149001))/100,
      pick(['completed','shipping','pending','refunded']),pick(['微信小程序','天猫','京东']),time(i)]
    if (kind === 'products') {
      const [name,category] = pick(products)
      const stock = num(8) ? 1+num(499) : 0
      return ['SKU-'+seq(i), name+' '+seq(i), category, (99+num(89901))/100, stock, stock>0]
    }
    const status = pick([200,200,200,200,404,429,503])
    return [time(i),'req-'+seed+'-'+seq(i),'GET','/v1/orders/'+order,status,status===503 ? 1500+num(1000) : 5+num(240)]
  })
  return {name:presets[kind],columns,rows}
}
