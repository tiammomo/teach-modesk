export const MAX_FILE = 2 * 1024 * 1024
export const MAX_ROWS = 10000
export const MAX_LINE = 32768
export const LEVELS = ['INFO', 'WARN', 'ERROR', 'DEBUG', 'OTHER']
export const HIDDEN = '[已隐藏]'
export const TRACE = 'tr-order-108'

const aliases = new Map([
  ['WARNING', 'WARN'], ['ERR', 'ERROR'], ['FATAL', 'ERROR'], ['CRITICAL', 'ERROR'],
  ['TRACE', 'DEBUG'], ['NOTICE', 'INFO']
])
const secretKey = /password|passwd|passphrase|credential|authorization|cookie|auth[-_]?key|api[-_]?key|access[-_]?key|private[-_]?key|secret|token|signature|session[-_]?id|^pwd$|^auth$/i
const possibleSecret = /(?:password|passwd|passphrase|credential|authorization|cookie|auth[-_]?key|api[-_]?key|access[-_]?key|private[-_]?key|secret|token|signature|session[-_]?id|\bpwd|\bauth)\b["']?\s*[:=]|\bbearer\s+\S|:\/\/[^/\s:@]+:[^/\s@]+@|-----BEGIN [^\r\n]*KEY-----/i

// Scrub the object before deriving indexed fields, previews or clipboard text.
// Unknown values in prose cannot be redacted reliably. Exports omit extra fields.
function scrub(value, depth = 0) {
  if (typeof value === 'string') return possibleSecret.test(value) ? HIDDEN : value
  if (value === null || typeof value !== 'object') return value
  if (depth >= 6) return '[层级过深]'
  if (Array.isArray(value)) return value.slice(0, 100).map(item => scrub(item, depth + 1))
  const fields = Object.create(null)
  for (const key of Object.keys(value).slice(0, 100)) {
    if (!possibleSecret.test(key)) fields[key] = secretKey.test(key) ? HIDDEN : scrub(value[key], depth + 1)
  }
  return fields
}

const zone = 8 * 3600000
const iso = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(?:[.,](\d{1,9}))?(Z|[+-]\d\d:?\d\d)?$/i

// Naive date-times use the same UTC+8 clock as the classroom order exercise.
export function timestamp(input) {
  const value = String(input ?? '').trim()
  if (/^\d{10}(\.\d{1,6})?$/.test(value)) return Math.round(Number(value) * 1000)
  if (/^\d{13}$/.test(value)) return Number(value)
  const match = value.match(iso)
  if (!match) return null
  const day = Date.parse(match[1] + 'T00:00:00Z')
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== match[1]) return null
  const time = Date.parse(match[1] + 'T' + match[2] + '.' + (match[3] || '0').slice(0, 3) + (match[4] || '+08:00'))
  return Number.isFinite(time) ? time : null
}

export function dateTime(time) {
  return time === null ? '时间未知' : new Date(time + zone).toISOString().slice(0,23).replace('T', ' ')
}

function scalar(value) {
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' ? String(value) : ''
}

function plainFields(text) {
  const stamp = text.match(/^\[?(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d{1,9})?(?:Z|[+-]\d\d:?\d\d)?|\d{10,13})\]?/i)
  const body = text.slice(stamp?.[0].length || 0).trim()
  const level = body.match(/^\[?(DEBUG|INFO|WARN(?:ING)?|ERROR|ERR|FATAL|CRITICAL|TRACE|NOTICE)\b\]?/i)
  const message = body.slice(level?.[0].length || 0).trim()
  return {
    timestamp: stamp?.[1],
    level: level?.[1],
    service: message.match(/\b(?:service|svc)[=:]([^\s\],]+)/i)?.[1] || message.match(/^\[([\w.-]+)\]/)?.[1],
    traceId: message.match(/\btrace(?:[_-]?id)?[=:]([^\s\],]+)/i)?.[1],
    message: message || text,
  }
}

function entry(data, id) {
  const rawLevel = scalar(data.level ?? data.severity ?? data.logLevel).trim().toUpperCase()
  const level = aliases.get(rawLevel) ?? (LEVELS.includes(rawLevel) ? rawLevel : 'OTHER')
  const time = timestamp(data.timestamp ?? data['@timestamp'] ?? data.time ?? data.ts)
  const service = scalar(data.service ?? data.serviceName ?? data['service.name'] ?? data.logger).trim() || '未标注'
  const traceId = scalar(data.traceId ?? data.trace_id ?? data.trace ?? data['trace.id']).trim()
  const message = scalar(data.message ?? data.msg ?? data.body ?? data.log) || '（未提供消息）'
  const stamp = dateTime(time)
  const index = [stamp, level, service, traceId, JSON.stringify(data)].join(' ').toLowerCase()
  return { id, time, stamp, level, service, traceId, message, data, index }
}

export function readLogs(input) {
  if (typeof input !== 'string' || new TextEncoder().encode(input).byteLength > MAX_FILE) {
    throw new Error('每次最多导入 2 MiB，请拆分文件。')
  }
  if (input.includes('\0')) throw new Error('检测到二进制内容，请选择 UTF-8 日志。')
  if (/-----BEGIN [^\r\n]*PRIVATE KEY-----/i.test(input)) {
    throw new Error('检测到私钥标记，请移除密钥内容后再导入。')
  }
  const rows = []
  let malformed = 0
  const lines = input.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].trim()
    if (!text) continue
    if (rows.length >= MAX_ROWS) throw new Error('每次最多导入 10,000 条日志，请拆分文件。')
    if (text.length > MAX_LINE) throw new Error('第 ' + (i + 1) + ' 行超过 32,768 个字符。')
    let data
    if (text[0] === '{') {
      try { data = scrub(JSON.parse(text)) } catch { malformed++ }
    }
    rows.push(entry(data ?? plainFields(scrub(text)), i + 1))
  }
  if (!rows.length) throw new Error('没有可读取的日志，请选择文件或粘贴内容。')
  return { rows, malformed }
}

export function filterRows(rows, {query = '', service = '', traceId = '', level = '', range = null} = {}) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return rows.filter(row =>
    (!service || row.service === service) && (!traceId || row.traceId === traceId) &&
    (!level || row.level === level) &&
    (!range || row.time !== null && row.time >= range.start && row.time < range.end) &&
    words.every(word => row.index.includes(word))
  )
}

export function byTime(rows, newest = true) {
  return rows.slice().sort((a, b) => {
    // Keep undated lines in file order if no timestamp was supplied.
    if (a.time === null && b.time === null) return a.id - b.id
    if (a.time === null || b.time === null) return a.time === null ? 1 : -1
    return (a.time - b.time || a.id - b.id) * (newest ? -1 : 1)
  })
}

export function histogram(rows, limit = 60) {
  const timed = rows.filter(row => row.time !== null)
  if (!timed.length) return []
  const times = timed.map(row => row.time)
  const min = Math.min(...times), max = Math.max(...times)
  const step = [1,10,100,1000,5000,10000,30000,60000,120000,300000,600000,1800000,3600000,86400000]
    .find(unit => Math.floor(max / unit) - Math.floor(min / unit) < limit) ||
    Math.ceil((max - min + 1) / (limit - 1))
  const start = Math.floor(min / step) * step
  const bins = Array.from({ length:Math.floor((max-start)/step)+1 }, (_,i) => ({
    start: start+i*step, end: start+(i+1)*step, count:0,
    INFO:0, WARN:0, ERROR:0, DEBUG:0, OTHER:0
  }))
  for (const row of timed) {
    const bin = bins[Math.floor((row.time-start)/step)]
    bin.count++
    bin[row.level]++
  }
  return bins
}

// Only export an explicit list of normalized fields, across all matching pages.
export function toJSONL(rows) {
  return rows.map(row => JSON.stringify({
    timestamp: row.time === null ? null : new Date(row.time).toISOString(),
    level:row.level, service:row.service, traceId:row.traceId, message:row.message
  })).join('\n')
}
