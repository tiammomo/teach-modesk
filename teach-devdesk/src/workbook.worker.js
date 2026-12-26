import { parseTable } from './table-data.mjs'

self.onmessage = async ({data}) => {
  try {
    // CSV and JSON imports can skip the Excel engine entirely.
    if (data.export) {
      const {writeWorkbook} = await import('./workbook.mjs')
      const bytes = await writeWorkbook(data.export)
      self.postMessage({bytes})
    } else {
      const tables = data.ext === 'xlsx' ? await (await import('./workbook.mjs')).readWorkbook(data.buffer)
        : [parseTable(new TextDecoder('utf-8',{fatal:true}).decode(data.buffer), data.ext)]
      self.postMessage({tables})
    }
  } catch (err) {
    const reason = String(err.message || '')
    self.postMessage({error:/[\u4e00-\u9fff]/.test(reason) ? reason.slice(0,180) : '无法转换，请检查文件是否完整、未加密且格式正确。'})
  }
}
