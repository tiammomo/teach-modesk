import { jsonTree } from './json-parse.mjs'
import * as toml from 'smol-toml'
import * as yaml from 'yaml'
import Papa from 'papaparse'
import { diffLines } from 'diff'
import { formatDialect, postgresql, mysql, sqlite, sql } from 'sql-formatter'

const utf8 = new TextEncoder()
const limit = 512 * 1024
const maxOutput = 2 * 1024 * 1024
function fail(message) { throw new Error(message) }
function validate(v, depth = 0) {
  if (depth > 80) fail('最多处理 80 层嵌套。')
  if (typeof v === 'bigint' || (typeof v === 'number' && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))))) {
    fail('跨格式转换不支持非有限数或超出安全整数范围的数值。请把长编号写成字符串。')
  }
  if (v && typeof v === 'object') Object.values(v).forEach(item => validate(item, depth + 1))
}

function renderJSON(text, {indent, mode}, tree = jsonTree(text)) {
  const pad = mode === 'min' ? '' : indent === 'tab' ? '\t' : indent === 4 ? '    ' : '  '
  const newline = pad ? '\n' : ''
  const parts = []
  let length = 0
  function write(s) {
    length += s.length
    if (length > maxOutput) fail('结果超过 2 MiB，请缩小输入。')
    parts.push(s)
  }
  function walk(node, depth) {
    if (!node.children?.length) {
      if (node.type === 'array') return write('[]')
      if (node.type === 'object') return write('{}')
      return write(text.slice(node.offset,node.offset + node.length))
    }
    const obj = node.type === 'object'
    write(obj ? '{' : '[')
    if (obj && mode === 'sort') {
      node.children.sort((a,b) => a.children[0].value < b.children[0].value ? -1 : 1)
    }
    node.children.forEach((child,i) => {
      if (i) write(',')
      write(newline + pad.repeat(depth + 1))
      if (obj) {
        walk(child.children[0], depth + 1)
        write(pad ? ': ' : ':')
        walk(child.children[1], depth + 1)
      } else walk(child, depth + 1)
    })
    write(newline + pad.repeat(depth) + (obj ? '}' : ']'))
  }
  walk(tree, 0)
  return { text:parts.join(''), note: tree.type === 'object' ? tree.children.length + ' 个顶层字段' : tree.type === 'array' ? tree.children.length + ' 个数组元素' : '单值' }
}

// Keep raw number tokens, escaped strings and object key order in both directions.
// Native JSON syntax errors can quote input. Only show position and category here.
function jsonLines(source, {mode, skipEmpty = true}) {
  const text = source.replace(/^\uFEFF/, '')
  const maxRows = 10000
  function parse(input, line) {
    try { return jsonTree(input) }
    catch (error) {
      const message = error.message || ''
      const at = /第 (\d+) 行，第 (\d+) 列/.exec(message)
      const point = at ? '第 ' + (line || at[1]) + ' 行，第 ' + at[2] + ' 列' : line ? '第 ' + line + ' 行' : '输入'
      const cause = message.includes('重复的字段名') ? '对象内存在重复的字段名' :
        message.includes('80 层') || error instanceof RangeError ? '嵌套过深' : 'JSON 语法错误'
      fail(point + ' · ' + cause + '。')
    }
  }
  if (mode === 'jsonl') {
    const root = parse(text)
    if (root.type !== 'array') fail('输入应是一个 JSON 数组，每个元素对应输出的一行。')
    if (root.children.length > maxRows) fail('最多转换 10000 条记录。')
    const lines = root.children.map(child => renderJSON(text, {mode:'min'}, child).text)
    return {text:lines.length ? lines.join('\n') + '\n' : '', note:lines.length + ' 条记录 · 每行一个 JSON 值'}
  }
  if (mode !== 'json') fail('请选择 JSONL 转换方向。')
  const lines = text.split(/\r\n?|\n/)
  if (lines.at(-1) === '') lines.pop()
  const rows = []
  let skipped = 0
  for (const [i, line] of lines.entries()) {
    if (/^[ \t]*$/.test(line)) {
      if (!skipEmpty) fail('第 ' + (i + 1) + ' 行为空，请移除或勾选「忽略空行」。')
      skipped++
      continue
    }
    if (rows.length >= maxRows) fail('最多转换 10000 条记录。')
    const tree = parse(line, i + 1)
    rows.push(renderJSON(line, {mode:'min'}, tree).text)
  }
  if (!rows.length) fail('请提供至少一行 JSON 数据。')
  const array = '[\n  ' + rows.join(',\n  ') + '\n]'
  return {text:array, note:rows.length + ' 条记录' + (skipped ? ' · 忽略 ' + skipped + ' 个空行' : ' · 保留数字原文')}
}

function asObject(text) {
  jsonTree(text)
  const value = JSON.parse(text)
  validate(value)
  return value
}

function config(text, {from,to}) {
  let value
  if (from === 'json') value = asObject(text)
  else if (from === 'toml') {
    try {
      value = toml.parse(text, {integersAsBigInt:'asNeeded'})
    } catch(e) {
      fail(`TOML 语法错误 · 第 ${e.line || 1} 行，第 ${e.column || 1} 列\n` + e.message)
    }
  } else {
    const doc = yaml.parseDocument(text)
    if (doc.errors.length || doc.warnings.length) fail('YAML 解析失败 · ' + (doc.errors[0] || doc.warnings[0]).message)
    yaml.visit(doc, {
      Alias() { fail('请先展开 YAML 别名。') },
      Pair(_, pair) {
        if (typeof pair.key?.value !== 'string') fail('YAML 字段名必须是字符串。')
      }
    })
    value = doc.toJS({maxAliasCount:0})
  }
  validate(value)
  if (to === 'json') return JSON.stringify(value,null,2)
  if (to === 'yaml') return yaml.stringify(JSON.parse(JSON.stringify(value)), {lineWidth:0}).trimEnd()
  if (value === null || Array.isArray(value) || typeof value !== 'object') fail('TOML 根节点必须是对象。')
  // The TOML writer silently drops null-valued keys unless we intercept them.
  const inspect = v => {
    if (v === null) fail('TOML 无法表示 null，请先修改空值。')
    if (typeof v === 'object') Object.values(v).forEach(inspect)
  }
  inspect(value)
  const encoded = toml.stringify(value).trimEnd()
  toml.parse(encoded)
  return encoded
}

function csv(text, mode) {
  if (mode === 'csv') {
    const items = asObject(text)
    if (!Array.isArray(items) || !items.length) fail('需要非空 JSON 对象数组。')
    const fields = new Set()
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) fail('每行都需要是 JSON 对象。')
      for (const [key,value] of Object.entries(item)) {
        if (!key.trim()) fail('列名不能为空。')
        fields.add(key)
        if (value !== null && typeof value === 'object') fail('CSV 不支持嵌套值，请先将数组或对象展开。')
      }
    }
    if (!fields.size || fields.size * items.length > 100000) fail('请提供 1 到 100000 个单元格。')
    const columns = [...fields]
    const records = items.map(row => columns.map(k => Object.hasOwn(row,k) ? row[k] : ''))
    return {text:Papa.unparse([columns,...records],{escapeFormulae:/^[\s]*[=+@\-\t\r]/, newline:'\n'}), note:'已转义可能的公式文本，null 和缺失值留空'}
  }
  const parsed = Papa.parse(text, {delimiter:',', skipEmptyLines:false})
  if (parsed.errors.length) fail('CSV 解析失败 · ' + parsed.errors[0].message)
  const [fields,...rows] = parsed.data
  if (!fields || fields.some(key => !key.trim()) || new Set(fields).size !== fields.length) fail('表头不能为空或重复。')
  if (/\r?\n$/.test(text)) rows.pop()
  if (rows.length * fields.length > 100000) fail('最多转换 100000 个单元格。')
  const headerLength = fields.reduce((sum, key)=>sum + key.length, 0)
  let count = 0
  const result = rows.map((row,i) => {
    if (row.length !== fields.length) fail(`第 ${i+2} 条记录的列数和表头不符。`)
    count += headerLength + row.join('').length
    if (count > maxOutput) fail('结果过大，请减少 CSV 行数。')
    return Object.fromEntries(fields.map((name,j) => [name,row[j]]))
  })
  return { text:JSON.stringify(result,null,2), note:rows.length + ' 行 · ' + fields.length + ' 列' }
}

function base64(text, mode) {
  if (mode === 'encode') {
    const bytes = utf8.encode(text)
    let binary = ''
    for (let offset=0;offset<bytes.length;offset+=8192) {
      binary += String.fromCharCode(...bytes.subarray(offset,offset+8192))
    }
    return btoa(binary)
  }
  let bytes
  try {
    bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0))
  } catch { fail('无效的 Base64 文本，请核对内容和末尾填充。') }
  try {
    return new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes)
  } catch { fail('解码结果不是有效的 UTF-8 文本。') }
}

function timestamp(text, unit) {
  const value = text.trim()
  let date
  if (unit === 'iso') {
    const match = /^(\d{4}-\d{2}-\d{2})[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
    if (!match) fail('需提供带时区的时间，例如 2026-12-08T15:30:00+08:00。')
    const day = new Date(match[1])
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== match[1]) fail('日期无效。')
    date = new Date(value.replace(' ', 'T'))
  } else {
    if (!/^-?\d+$/.test(value)) fail('时间戳需要十进制整数，请核对所选单位。')
    date = new Date(Number(value) * (unit === 'sec' ? 1000 : 1))
  }
  if (!Number.isFinite(date.getTime())) fail('日期超出范围。')
  const format = zone => new Intl.DateTimeFormat('zh-CN',{dateStyle:'full',timeStyle:'long',timeZone:zone}).format(date)
  return ['Unix 时间戳（秒）', Math.floor(date.getTime()/1000), '', 'Unix 时间戳（毫秒）',date.getTime(),'','ISO 8601 · UTC',date.toISOString(),'','北京时间 · Asia/Shanghai',format('Asia/Shanghai'),'','浏览器时区 · ' + Intl.DateTimeFormat().resolvedOptions().timeZone,format()].join('\n')
}

function compare(source, target, trim) {
  if (source.split('\n').length + target.split('\n').length > 8000) fail('两份文本合计最多 8000 行。')
  const diff = diffLines(source,target,{ignoreWhitespace:trim,timeout:450,maxEditLength:2000})
  if (!diff) fail('差异过多，建议分段比较。')
  let added = 0
  let removed = 0
  const rows = []
  for (const {added:add,removed:del,value} of diff) {
    const mark = add ? '+' : del ? '-' : ' '
    for (const line of value.replace(/\n$/, '').split('\n')) {
      if (add) added++
      if (del) removed++
      rows.push(mark + ' ' + line)
    }
    if (!value.endsWith('\n') && (add || del)) rows.push('  ↳ 文件末尾无换行')
  }
  return {text:rows.join('\n'), note:added + removed ? `新增 ${added} 行 · 删除 ${removed} 行` : '内容相同'}
}

export function transform(id, options) {
  const {source,mode} = options
  if (utf8.encode(source).byteLength > limit || utf8.encode(options.target || '').byteLength > limit) fail('单份文本最多 512 KiB。')
  if (source.includes('\0') && ['json','jsonl','config','csv'].includes(id)) fail('检测到空字节（NUL），请检查文件编码或文件是否已损坏。')
  let result
  switch (id) {
    case 'json': result = renderJSON(source, options); break
    case 'jsonl': result = jsonLines(source, options); break
    case 'config': result = {text: config(source,options), note:'重新序列化会移除注释'}; break
    case 'csv': result = csv(source,mode); break
    case 'base64': result = {text:base64(source,mode)}; break
    case 'url':
      try {
        result = {text:mode === 'encode' ? encodeURIComponent(source) : decodeURIComponent(source)}
      } catch { fail('无效的 URL 百分号编码或 UTF-8 序列。') }
      break
    case 'time': result = {text:timestamp(source,mode)}; break
    case 'diff': result = compare(source, options.target, options.trim); break
    case 'lines': {
      const lines = source.split('\n')
      if (mode === 'unique') result = {text:[...new Set(lines)].join('\n')}
      if (mode === 'trim') result = {text:lines.map(x=>x.trim()).filter(Boolean).join('\n')}
      if (mode === 'sort') result = {text:lines.sort().join('\n')}
      break
    }
    case 'sql': {
      if (source.length > 32000) fail('SQL 最多 32000 个字符。')
      const dialect = {postgresql,mysql,sqlite,sql}[mode]
      result = {text:formatDialect(source,{dialect,keywordCase:options.upper ? 'upper' : 'preserve'}),note:'仅排版，不执行语句'}
      break
    }
    case 'uuid': {
      if (!Number.isInteger(options.count) || options.count < 1 || options.count > 1000) fail('请输入 1 至 1000 之间的整数。')
      let text = Array.from({length:options.count},()=> crypto.randomUUID()).join('\n')
      if (options.upper) text = text.toUpperCase()
      if (options.compact) text = text.replaceAll('-','')
      result = {text, note:options.count + ' 个 UUID v4'}
      break
    }
    default: fail('未知工具。')
  }
  if (utf8.encode(result.text).byteLength > maxOutput) fail('结果超过 2 MiB，请缩小输入。')
  return result
}
