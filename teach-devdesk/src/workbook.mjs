import ExcelJS from 'exceljs'
import { unzipSync } from 'fflate'
import { fileLimit, checkedTable, checkSize, maxCells } from './table-data.mjs'

function inspect(buffer) {
  if (!buffer.byteLength || buffer.byteLength > fileLimit) throw new Error('工作簿需为 4 MiB 以内的 XLSX。')
  let total = 0
  let entries = 0
  let sheets = 0
  unzipSync(new Uint8Array(buffer), {
    filter(entry) {
      total += entry.originalSize
      if (++entries > 600 || total > 16 * 1024 ** 2) throw new Error('工作簿展开后超过 16 MiB 或文件项过多。')
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(entry.name) && ++sheets > 16) throw new Error('最多读取 16 张工作表。')
      if (/vbaProject\.bin$|^xl\/externalLinks\//i.test(entry.name)) throw new Error('请先移除宏和外部数据链接。')
      return false
    }
  })
  if (!sheets) throw new Error('没有找到 XLSX 工作表。')
}

function valueOf(value) {
  if (value == null) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value !== 'object') return value
  if ('formula' in value || 'sharedFormula' in value) {
    if (value.result == null) throw new Error('公式缺少缓存结果，请先在原应用中粘贴为值。')
    return valueOf(value.result)
  }
  if (value.richText) return value.richText.map(part=>part.text).join('')
  if (value.error) return value.error
  if ('text' in value) return String(value.text)
  throw new Error('表格中存在无法转换的单元格。')
}

export async function readWorkbook(buffer) {
  inspect(buffer)
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(buffer, {ignoreNodes:['dataValidations','mergeCells','conditionalFormatting','drawing','tableParts','extLst']})
  const tables = []
  const budget = {remaining: 8 * 1024 ** 2}
  let total = 0
  for (const sheet of book.worksheets) {
    if (sheet.state !== 'visible' || !sheet.rowCount) continue
    const n = sheet.rowCount - 1
    const m = sheet.columnCount
    checkSize(n,m)
    total += n * m
    if (total > maxCells) throw new Error('工作簿各表合计最多 5 万个数据单元格。')
    const row = number => {
      const values = sheet.getRow(number).values
      return Array.from({length:m},(_,i)=>valueOf(values[i+1]))
    }
    try {
      const columns = row(1)
      const rows = Array.from({length:n},(_,i)=>row(i+2))
      const table = checkedTable(columns, rows, sheet.name, budget)
      table.hasHiddenCells = sheet.columns.some(c=>c.hidden) || rows.some((_,i)=>sheet.getRow(i+2).hidden)
      tables.push(table)
    } catch (err) { throw new Error(sheet.name + ' · ' + err.message) }
  }
  if (!tables.length) throw new Error('没有可见且非空的工作表。')
  return tables
}

export async function writeWorkbook({columns, rows}) {
  checkedTable(columns, rows)
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('数据', {views:[{state:'frozen', ySplit:1}]})
  sheet.addRow(columns)
  sheet.addRows(rows)
  sheet.autoFilter = {from:{row:1,column:1},to:{row:rows.length+1,column:columns.length}}
  sheet.getRow(1).height = 23
  sheet.getRow(1).eachCell(cell=>{
    cell.font = {bold:true,color:{argb:'FFFFFFFF'}}
    cell.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF55379D'}}
    cell.alignment = {vertical:'middle'}
  })
  columns.forEach((key,i)=>{
    const sample = [key, ...rows.slice(0,80).map(r=>r[i] ?? '')]
    const width = Math.max(...sample.map(x=>String(x).replace(/[^\x00-\x7f]/g,'xx').length))
    sheet.getColumn(i+1).width = Math.min(50,Math.max(12,width+4))
  })
  return book.xlsx.writeBuffer()
}
