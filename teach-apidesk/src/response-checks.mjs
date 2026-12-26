// Each tab owns its rules. They never become part of the request, history or collection.
export function createChecks(sampleId) {
  return {
    status: sampleId === 'example-0' ? '200' : '2xx',
    fields: sampleId === 'example-0' ? [
      { path: '/data/0/status', operator: 'equals', expected: '"completed"' },
      { path: '/total', operator: 'exists', expected: '' },
    ] : [],
  }
}

// Parse once for a given response, independently of edits to the rules.
export function parsePayload({ binary, body }) {
  if (binary) return { error: '二进制响应' }
  if (!body) return { error: '响应体为空' }
  try { return { value: JSON.parse(body) } }
  catch { return { error: '响应体不是有效的 JSON' } }
}

export function atPath(value, path) {
  if (!path.startsWith('/') || /~(?![01])/.test(path)) return { error: '路径以 / 开头，~ 请写成 ~0' }
  for (const segment of path.slice(1).split('/')) {
    const key = segment.replaceAll('~1', '/').replaceAll('~0', '~')
    if (value === null || typeof value !== 'object' ||
      (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key)) ||
      !Object.hasOwn(value, key)) return { error: '字段不存在' }
    value = value[key]
  }
  return { value }
}

const unsafeNumber = v => typeof v === 'number' && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)
function checkField(rule, payload) {
  if (payload.error) return { pass: false, message: payload.error }
  const { value, error } = atPath(payload.value, rule.path)
  if (error) return { pass: false, message: error }
  if (rule.operator === 'exists') return { pass: true, message: '字段存在' }
  let expected
  try { expected = JSON.parse(rule.expected) }
  catch { return { pass: false, message: '请填写 JSON 值，文本加双引号' } }
  if (expected !== null && typeof expected === 'object') return { pass: false, message: '请比较具体字段' }
  if (unsafeNumber(value) || unsafeNumber(expected)) return { pass: false, message: '数字过大，请核对原文' }
  if (value !== null && typeof value === 'object') return { pass: false, message: '实际为数组或对象' }
  const shown = typeof value === 'string' && value.length > 60 ? value.slice(0, 60) + '…' : value
  return { pass: expected === value, message: '实际 ' + JSON.stringify(shown) }
}

export function evaluateChecks(rules, status, payload) {
  const target = rules.status.trim().toLowerCase()
  const valid = /^[1-5](?:\d{2}|xx)$/.test(target)
  const http = {
    pass: valid && (target === String(status) || target === Math.floor(status / 100) + 'xx'),
    message: valid ? '实际 ' + status : '填写状态码或类别，如 2xx',
  }
  const rows = [http, ...rules.fields.map(rule => checkField(rule, payload))]
  return { rows, passed: rows.filter(row => row.pass).length }
}
