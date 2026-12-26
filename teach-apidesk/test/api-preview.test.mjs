import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexBody, renderPage, findBody, pageSize, pageLines } from '../src/api-preview.mjs'

function verifyPages(raw) {
  const doc = indexBody(raw, false)
  let text = ''
  let line = 1
  for (const [index, page] of doc.pages.entries()) {
    const shown = renderPage(doc, index, [])
    assert.equal(page.line, line)
    assert.equal(shown.line, line)
    assert.ok(shown.lines.length <= pageLines)
    const part = shown.lines.map(row => row.map(span => span.text).join('')).join('\n')
    assert.ok(part.length <= pageSize)
    assert.ok(part.isWellFormed())
    text += part
    line += shown.lines.length - 1
    if (index + 1 < doc.pages.length && !shown.partialEnd) {
      text += '\n'
      line++
    }
  }
  assert.equal(text, raw)
}

test('分页按行和字符双限，保留空行、换行符、续行与代理对', () => {
  for (const text of [
    '', 'a\r\nb', '\n'.repeat(2400), 'x\n'.repeat(pageLines), 'x'.repeat(pageSize) + '\n',
    'x'.repeat(pageSize - 1) + '🔍'.repeat(pageSize) + '\r\n中文\n',
    ('abc\n' + 'z'.repeat(pageSize + 3) + '\n').repeat(5),
    'a'.repeat(pageSize - 1) + '\n\n' + 'x'.repeat(pageSize - 1),
  ]) verifyPages(text)
})

test('长单行跨页搜索保留完整命中，正则字符按字面量匹配', () => {
  const query = '[a.*?]👩'
  const text = 'x'.repeat(pageSize - 1) + query + 'y'.repeat(pageSize * 9) + query.toUpperCase()
  const doc = indexBody(text, true)
  assert.equal(doc.json, false)
  const { hits } = findBody(doc, query, false)
  assert.equal(hits.length, 2)
  const rows = doc.pages.map((_, i) => renderPage(doc, i, hits).lines.flat())
  assert.equal(rows.flat().map(span => span.text).join(''), text)
  assert.equal(rows.flat().filter(span => span.hit !== undefined).length, 2)
  assert.equal(findBody(doc, query, true).hits.length, 1)
  for (const [i, hit] of hits.entries()) {
    const view = renderPage(doc, hit.page, hits)
    assert.equal(view.line, 1)
    assert.equal(view.lines.flat().filter(s => s.hit === i).map(s => s.text).join(''), i ? query.toUpperCase() : query)
  }
})

test('JSON 格式化后可搜索末尾字段，跨语法高亮保留大整数，限制最多一千条命中', () => {
  const needle = '"id": 9007199254740993'
  const doc = indexBody('[' + '{"txt":"一段数据"},'.repeat(2000) + '{' + needle + '}]', true)
  const { hits } = findBody(doc, needle, true)
  const match = hits[0]
  assert.ok(match.page > 0)
  const row = renderPage(doc, match.page, hits).lines.flat()
  assert.equal(row.filter(s => s.hit === 0).map(s => s.text).join(''), needle)
  const common = findBody(doc, 'txt', false)
  assert.equal(common.hits.length, 1000)
  assert.equal(common.limited, true)
  assert.equal(findBody(indexBody('a'.repeat(1000), false), 'a', false).limited, false)
})
