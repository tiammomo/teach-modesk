import {test} from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import {csvText,jsonText,matchRows,parseTable,sampleTable,checkedTable} from '../src/table-data.mjs'
import {readWorkbook,writeWorkbook} from '../src/workbook.mjs'

test('模拟数据按种子复现，限制条数与种子范围',()=>{
  for (const kind of ['orders','products','events']) {
    const table = sampleTable(kind,100,301)
    assert.deepEqual(table,sampleTable(kind,100,301))
    assert.notDeepEqual(table,sampleTable(kind,100,302))
    assert.equal(table.rows.length,100)
  }
  assert.throws(()=>sampleTable('orders',1001,1))
  assert.throws(()=>sampleTable('events',1,0))
})
test('按可见列筛选，数字排序、空值和输入顺序相互独立',()=>{
  const rows=[['无',null],['上海',42],['杭州',9]]
  assert.deepEqual(matchRows(rows,[1],'杭',null),[])
  assert.deepEqual(matchRows(rows,[0],'杭',null),[rows[2]])
  assert.deepEqual(matchRows(rows,[1],'',{index:1,direction:1}),[rows[2],rows[1],rows[0]])
  assert.equal(rows[0][0],'无')
})
test('CSV 文本保留编号与引号，导出转义公式，拒绝重复列、超限和不精确长编号',()=>{
  const {columns,rows}=parseTable('id,name\r\n0001,"a,b"\r\n0002,=1+1\r\n','csv')
  assert.equal(rows[0][0],'0001')
  assert.equal(rows[0][1],'a,b')
  assert.match(csvText(columns,rows),/'=1\+1/)
  assert.equal(JSON.parse(jsonText(columns,rows))[1].name,'=1+1')
  assert.throws(()=>parseTable('[{"a":1,"a":2}]','json'),/重复/)
  assert.throws(()=>parseTable('[{"x":9007199254740993}]','json'),/长编号/)
  assert.throws(()=>parseTable('a,a\n1,2','csv'),/表头/)
  assert.throws(()=>checkedTable(['id'], Array(5001).fill(['o'])),/上限/)
})
test('XLSX 往返保留中文、空单元格、布尔、数字与看似公式的文本',async()=>{
  const columns=['id','价格','支付','注释','编码']
  const rows=[['0009',9.99,false,null,'=1+1'],['0010',0,true,'测试','+23']]
  const buffer=await writeWorkbook({columns,rows})
  const [sheet]=await readWorkbook(buffer)
  assert.deepEqual(sheet.columns,columns)
  assert.deepEqual(sheet.rows,rows)
})
test('多表读取忽略隐藏工作表，仅采用公式的缓存结果',async()=>{
  const book=new ExcelJS.Workbook()
  const a=book.addWorksheet('一')
  a.addRows([['id','x'],[1,{formula:'1+1',result:2}]])
  book.addWorksheet('隐藏',{state:'hidden'}).addRows([['id'],[2]])
  book.addWorksheet('二').addRows([['id'],['x']])
  const tables=await readWorkbook(await book.xlsx.writeBuffer())
  assert.deepEqual(tables.map(t=>t.name),['一','二'])
  assert.equal(tables[0].rows[0][1],2)
  a.addRow([2,{formula:'1+1'}])
  await assert.rejects(readWorkbook(await book.xlsx.writeBuffer()),/缓存/)
})
test('默认表格的订单金额、状态和时间与 JSON 示例一致，前五笔可跨工具核对',async()=>{
  const {tools} = await import('../src/catalog.js')
  const order = JSON.parse(tools.find(tool=>tool.id==='json').sample)
  const {rows} = sampleTable('orders',52,108)
  assert.deepEqual(rows[0],[order.order_no,order.customer.city,order.amount,order.status,order.channel,new Date(order.created_at).toISOString()])
  assert.deepEqual(rows.slice(0,5).map(row=>row[2]),[599,1299,247.9,86,128.8])
  assert.equal(sampleTable('orders',1,108).rows.length,1)
})
test('工作簿提示已展开的隐藏行列，所有工作表共享文本容量上限',async()=>{
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('一')
  sheet.addRows([['id','备注'],[1,'123'],[2,'456']])
  sheet.getColumn(2).hidden = true
  const second=book.addWorksheet('二')
  second.addRows([['id'],[12]])
  second.getRow(2).hidden = true
  const tables=await readWorkbook(await book.xlsx.writeBuffer())
  assert.deepEqual(tables.map(t=>t.hasHiddenCells),[true,true])
  assert.equal(tables[0].rows[0][1],'123')
  const text = 'a'.repeat(32767)
  for(const tab of [sheet,second]) for (let i=0; i<130; i++) tab.addRow([text])
  await assert.rejects(readWorkbook(await book.xlsx.writeBuffer()),/文本总量/)
})
