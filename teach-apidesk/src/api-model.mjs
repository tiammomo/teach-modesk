export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
export const field = (key = '', value = '', enabled = true) => ({ key, value, enabled })

export function parseParams(url) {
  const clean = url.split('#')[0]
  if (!clean.includes('?')) return []
  return [...new URLSearchParams(clean.slice(clean.indexOf('?') + 1))].map(([k, v]) => field(k, v))
}

export function withParams(url, params) {
  // Editing a note must not normalize an otherwise unchanged query string.
  const previous = parseParams(url)
  const enabled = params.filter(p => p.enabled && p.key)
  if (enabled.length === previous.length && enabled.every(({key,value},i) =>
    key === previous[i].key && value === previous[i].value)) return url
  const encode = str => encodeURIComponent(str).replace(/%7B%7B([\w.-]+)%7D%7D/g, '{{$1}}')
  const query = enabled
    .map(p => encode(p.key) + '=' + encode(p.value)).join('&')
  const hash = url.indexOf('#')
  return url.split(/[?#]/)[0] + (query ? '?' + query : '') + (hash < 0 ? '' : url.slice(hash))
}

export function request(name = '未命名请求', method = 'GET', url = '', body = '') {
  return {
    name, method, url, params: parseParams(url), headers: [field('Accept', 'application/json')],
    bodyType: body ? 'JSON' : '无', body, form: [], auth: '无需认证', token: '', user: '', password: '', timeout: 15, replay: false,
  }
}

const examples = [
  ['订单管理', '查询订单列表', 'GET', '/orders?status=completed&limit=10'],
  ['订单管理', '获取订单详情', 'GET', '/orders/MO20261208108'],
  ['订单管理', '创建订单', 'POST', '/orders', { customer: '林知夏', city: '杭州', amount: 599 }],
  ['订单管理', '更新订单状态', 'PATCH', '/orders/MO20261208108', { status: 'shipping' }],
  ['订单管理', '删除订单', 'DELETE', '/orders/MO20261208108'],
  ['商品中心', '查询商品列表', 'GET', '/products'],
  ['商品中心', '新增商品', 'POST', '/products', { name: '蓝牙鼠标', price: 159 }],
  ['客户与服务', '查询客户列表', 'GET', '/customers'],
  ['客户与服务', '服务健康检查', 'GET', '/health'],
]
export const samples = examples.map(([group, name, method, path, body], i) => ({
  ...request(name, method, '{{baseUrl}}/v1' + path, body && JSON.stringify(body, null, 2)),
  // Saving, replaying, and duplicating replace the collection ID but keep the safety prompt.
  id: 'example-' + i, group, example: true,
}))

samples[0].params[0].note = "订单状态"
samples[0].params[1].note = "每页条数"

export function compile(spec, variables) {
  if (!methods.includes(spec.method)) throw new Error('请检查请求方法')
  if (spec.timeout < 1 || spec.timeout > 60 || !Number.isFinite(spec.timeout)) throw new Error('超时应为 1 至 60 秒')
  const env = new Map(variables.filter(v => v.enabled && v.key).map(v => [v.key, v.value]))
  const expand = (text, encode = false) => text.replace(/{{([\w.-]+)}}/g, (_, key) => {
    if (!env.has(key) || env.get(key) === '') throw new Error('请先在环境中配置变量 ' + key)
    return encode ? encodeURIComponent(env.get(key)) : env.get(key)
  })
  const [base, ...query] = spec.url.trim().split('?')
  if (spec.documentSource && /[{}]/.test(base.replace(/\{\{[\w.-]+\}\}/g,''))) {
    throw new Error('请先替换导入地址中的单花括号占位符，或手动改为双花括号环境变量。')
  }
  const url = expand(base) + (query.length ? '?' + expand(query.join('?'), true) : '')
  if (url.length > 8192) throw new Error('地址最多 8192 个字符')
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) throw new Error('请填写完整的 HTTP 或 HTTPS 地址')
  if (new URL(url).username || new URL(url).password) throw new Error('请在认证面板配置凭证')
  const headers = spec.headers.filter(p => p.enabled && p.key).map(({ key, value }) => ({
    key: expand(key.trim()), value: expand(value),
  }))
  function has(key) { return headers.some(h => h.key.toLowerCase() === key) }
  if (spec.auth !== '无需认证' && has('authorization')) throw new Error('请先移除重复的 Authorization 请求头')
  if (spec.auth === 'Bearer Token') {
    if (!spec.token) throw new Error('请填写 Bearer Token')
    headers.push({ key: 'Authorization', value: 'Bearer ' + expand(spec.token) })
  }
  if (spec.auth === 'Basic Auth') {
    const username = expand(spec.user)
    if (!username || username.includes(':')) throw new Error('请填写不含冒号的 Basic 用户名')
    const bytes = new TextEncoder().encode(username + ':' + expand(spec.password))
    headers.push({ key: 'Authorization', value: 'Basic ' + btoa(Array.from(bytes, c => String.fromCharCode(c)).join('')) })
  }
  const result = { url, method: spec.method, headers, timeoutMs: spec.timeout * 1000 }
  if (spec.bodyType !== '无' && !['GET', 'HEAD'].includes(spec.method)) {
    if (spec.bodyType === '表单') {
      const params = new URLSearchParams()
      for (const item of spec.form) {
        if (item.enabled && item.key) params.append(expand(item.key), expand(item.value))
      }
      result.body = params.toString()
    } else result.body = expand(spec.body)
    if (spec.bodyType === 'JSON') {
      try { JSON.parse(result.body) } catch { throw new Error('请检查请求体的 JSON 格式') }
    }
    const mime = { JSON: 'application/json', '文本': 'text/plain', '表单': 'application/x-www-form-urlencoded' }
    if (!has('content-type')) headers.push({ key: 'Content-Type', value: mime[spec.bodyType] })
  }
  return result
}

export function curl({ url, method, headers, body = undefined, timeoutMs }) {
  const quote = text => "'" + text.replaceAll("'", "'\\''") + "'"
  const parts = ['curl -i --globoff', method === 'HEAD' ? '--head' : '-X ' + method, '--max-time ' + timeoutMs / 1000]
  for (const h of headers) parts.push('-H ' + quote(h.key + ': ' + h.value))
  if (body !== undefined) parts.push('--data-raw ' + quote(body))
  parts.push(quote(url))
  return parts.join(' ')
}

export function withoutAuth(spec) {
  const clean = JSON.parse(JSON.stringify(spec))
  clean.user = clean.password = clean.token = ''
  clean.headers = clean.headers.filter(h =>
    dynamicName(h.key) ? !literal(h.value) : !credentialName(h.key))
  if (clean.bodyType !== '表单') clean.form = []
  if (!['文本', 'JSON'].includes(clean.bodyType)) clean.body = ''
  return clean
}

// Validate syntax, then add whitespace directly to the source tokens. Parsing
// and serializing through JS numbers would round 64-bit IDs and lose duplicate keys.
export function formatJSON(raw) {
  JSON.parse(raw)
  const tokens = raw.match(/"(?:[^"\\]|\\.)*"|[^\s"{}\[\],:]+|[\[\]{},:]/g)
  const result = []
  let level = 0
  let length = 0
  function append(text) {
    length += text.length
    if (length > 1024 * 1024) throw new Error('格式化结果过大')
    result.push(text)
  }
  const newline = () => append('\n' + '  '.repeat(level))
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === '{' || token === '[') {
      append(token)
      if (tokens[i + 1] === '}' || tokens[i + 1] === ']') append(tokens[++i])
      else { level++; newline() }
    } else if (token === '}' || token === ']') {
      level--; newline(); append(token)
    } else if (token === ',') {
      append(token); newline()
    } else append(token === ':' ? ': ' : token)
  }
  return result.join('')
}

const credentialName = key => /authorization|cookie|token|secret|api[-_]?key|pass(?:word|wd|phrase)|session[-_]?id|signature|credential|private[-_]?key/i.test(key)
// The environment may change before replay. Treat templated keys as potentially
// sensitive without resolving or recording any environment values.
const dynamicName = key => /\{\{[\w.-]+\}\}/.test(key)
export const sensitiveName = key => credentialName(key) || dynamicName(key)
const literal = value => value !== '' && !/^\{\{[\w.-]+\}\}$/.test(value)

// JSON.parse only retains the last value for a duplicate key. Validate first,
// then inspect all key tokens, including escaped and repeated names, in source.
function sensitiveJSON(body) {
  JSON.parse(body)
  const token = /("(?:[^"\\]|\\.)*")\s*(:\s*)?/g
  let match
  while ((match = token.exec(body))) {
    if (!match[2] || !sensitiveName(JSON.parse(match[1]))) continue
    if (body[token.lastIndex] !== '"') return true
    const value = token.exec(body)
    if (!value || literal(JSON.parse(value[1]))) return true
  }
  return false
}

// This guard supplements the explicit persistence opt-in. Arbitrary free text
// cannot be identified reliably. Prompt users to substitute variables too.
export function hasSensitiveFields(spec) {
  const rows = [...spec.params, ...parseParams(spec.url), ...(spec.form || [])]
  if (rows.some(item => sensitiveName(item.key) && literal(item.value))) return true
  const fragment = spec.url.split('#').slice(1).join('#')
  if (fragment && [...new URLSearchParams(fragment)].some(([key, value]) => sensitiveName(key) && literal(value))) return true
  if (!spec.body) return false
  if (spec.bodyType === 'JSON' || /^\s*(?:\[|\{(?!\{))/.test(spec.body)) {
    try { return sensitiveJSON(spec.body) }
    catch {
      // A malformed JSON draft might still contain plain credentials.
      if (sensitiveName(spec.body)) return true
    }
  }
  return [...new URLSearchParams(spec.body)].some(([key, value]) => sensitiveName(key) && literal(value))
}

// Compare only data used by compile(). Do not expand environment variables or
// let notes, disabled rows, or inactive body/auth modes invalidate a response.
export function messageSnapshot({ method, url, headers, bodyType, body, form, auth, user, password, token, timeout }) {
  const active = rows => rows.filter(row => row.enabled && row.key)
  const headerValues = active(headers).map(row => [row.key.trim(),row.value])
  const payload = ['GET','HEAD'].includes(method) || bodyType === '无' ? null :
    [bodyType, bodyType === '表单' ? active(form).map(row => [row.key,row.value]) : body]
  const credentials = auth === 'Bearer Token' ? [auth,token] : auth === 'Basic Auth' ? [auth,user,password] : null
  return JSON.stringify([method,url.trim(),headerValues,payload,credentials,timeout])
}

// Keep disabled rows and per-key notes when the address bar is edited.
export function syncParams(url, previous) {
  const rows = parseParams(url)
  const notes = new Map()
  for (const item of previous) {
    if (!item.enabled || !item.key) continue
    if (!notes.has(item.key)) notes.set(item.key, [])
    notes.get(item.key).push(item.note)
  }
  for (const item of rows) {
    const note = notes.get(item.key)?.shift()
    if (note) item.note = note
  }
  previous.forEach((item, index) => {
    if (!item.enabled || !item.key) rows.splice(index, 0, item)
  })
  return rows
}
