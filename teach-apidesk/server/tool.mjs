import { decodeBody } from './response.mjs'
import { validateHeaderName, validateHeaderValue } from 'node:http'

const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
const managedHeaders = new Set([
  'host', 'connection', 'content-length', 'transfer-encoding', 'expect', 'te',
  'trailer', 'keep-alive', 'upgrade', 'proxy-authorization', 'proxy-connection',
])
const MAX_BYTES = 2 * 1024 * 1024

function prepare(input) {
  const { method, url, headers = [], body, timeoutMs = 15000 } = input ?? {}
  if (!methods.has(method)) throw new Error('请选择支持的 HTTP 方法')
  if (typeof url !== 'string' || url.length > 8192 || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
    throw new Error('请输入完整的 http:// 或 https:// 地址')
  }
  const target = new URL(url)
  if (target.username || target.password) throw new Error('请在认证面板配置凭证，勿在 URL 中填写')
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) {
    throw new Error('超时需在 1 至 60 秒之间')
  }
  if (!Array.isArray(headers) || headers.length > 80) throw new Error('最多支持 80 个请求头')
  const fields = new Headers()
  for (const item of headers) {
    const { key, value } = item ?? {}
    if (typeof key !== 'string' || typeof value !== 'string') throw new Error('请求头格式不正确')
    try {
      validateHeaderName(key)
      validateHeaderValue(key, value)
    } catch {
      throw new Error('请求头名称或值无效，请检查是否包含中文、换行或非法字符')
    }
    if (managedHeaders.has(key.toLowerCase())) throw new Error(`请求头 ${key} 由客户端管理`)
    fields.append(key, value)
  }
  if (body !== undefined) {
    if (method === 'GET' || method === 'HEAD') throw new Error(`${method} 不支持请求体`)
    if (typeof body !== 'string' || Buffer.byteLength(body) > 512 * 1024) throw new Error('请求体需为 512 KiB 以内的文本')
  }
  return { target, init: { method, headers: fields, body, redirect: 'manual' }, timeoutMs }
}

// Keep cancellation active through the entire decoded response. Content-Length
// alone is insufficient for compressed bodies or chunked transfers.
export async function sendRequest(input, signal, origin) {
  const { target, init, timeoutMs } = prepare(input)
  const localDesk = target.origin === origin || (target.hostname === '127.0.0.1' && ['4311', '4312', '4313'].includes(target.port))
  if (localDesk && !(target.origin === origin && target.pathname.startsWith('/demo/'))) {
    throw new Error('为保护本地会话，请仅访问工作台的 /demo/ 示例路径')
  }
  if (localDesk) {
    for (const key of [...init.headers.keys()]) {
      if (/authorization|cookie|token|secret|api[-_]?key/i.test(key)) init.headers.delete(key)
    }
  }
  const timeout = AbortSignal.timeout(timeoutMs)
  const cancelled = signal ? AbortSignal.any([timeout, signal]) : timeout
  const start = performance.now()
  try {
    const response = await fetch(target, { ...init, signal: cancelled })
    const ttfb = Math.round(performance.now() - start)
    const headers = [...response.headers].filter(([key]) => key !== 'set-cookie')
    for (const value of response.headers.getSetCookie()) headers.push(['set-cookie', value])
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body ?? []) {
      bytes += chunk.length
      if (bytes > MAX_BYTES) throw new Error('响应解压后超过 2 MiB，已停止接收')
      chunks.push(chunk)
    }
    const buffer = Buffer.concat(chunks, bytes)
    const type = response.headers.get('content-type') || ''
    const content = decodeBody(buffer, type)
    return {
      status: response.status, statusText: response.statusText, headers,
      ttfb, ms: Math.round(performance.now() - start), bytes, ...content,
    }
  } catch (err) {
    if (signal?.aborted) throw new Error('请求已取消')
    if (timeout.aborted) throw new Error('请求超时，请检查目标服务或调整超时设置')
    if (err instanceof TypeError) {
      const code = err.cause?.code
      throw new Error('请求失败，请检查地址、网络和 TLS 证书' + (code ? ` (${code})` : ''))
    }
    throw err
  }
}

export async function handle({ path, body, signal, origin }) {
  if (path !== '/api/send') return
  try {
    return await sendRequest(body, signal, origin)
  } catch (error) {
    throw Object.assign(error, { status: error.status || 400 })
  }
}

const orders = [
  { order_no: 'MO20261208108', customer: '林知夏', city: '杭州', amount: 599, status: 'completed', channel: '微信小程序' },
  { order_no: 'MO20261208109', customer: '周屿', city: '上海', amount: 1299, status: 'shipping', channel: '天猫' },
  { order_no: 'MO20261208110', customer: '何雨辰', city: '南京', amount: 247.9, status: 'completed', channel: '京东' },
  { order_no: 'MO20261208111', customer: '陈之遥', city: '北京', amount: 86, status: 'pending', channel: '微信小程序' },
  { order_no: 'MO20261208112', customer: '孟青', city: '成都', amount: 128.8, status: 'completed', channel: '天猫' },
]

async function readDemoInput(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 65536) throw new Error('请求体太大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString()
  if (/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type'] || '')) {
    const data = Object.create(null)
    for (const [key, value] of new URLSearchParams(text)) {
      if (!Object.hasOwn(data, key)) data[key] = value
      else if (Array.isArray(data[key])) data[key].push(value)
      else data[key] = [data[key], value]
    }
    return data
  }
  const value = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请求体应为 JSON 对象')
  return value
}

// A deterministic, stateless local service. Sample mutations echo a simulated
// result only. Never return the client's authorization headers or cookies.
export async function demo({ path, req, res, origin }) {
  const { searchParams } = new URL(req.url, origin)
  const route = req.method + ' ' + path
  function reply(status, payload) {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'x-service': 'ApiDesk Demo', 'x-content-type-options': 'nosniff',
    })
    res.end(JSON.stringify(payload))
  }
  if (route === 'GET /demo/v1/orders') {
    const status = searchParams.get('status')
    const limit = Number(searchParams.get('limit') ?? 10)
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return reply(400, { error: 'limit 取值为 1 至 100' })
    const data = orders.filter(order => !status || order.status === status)
    return reply(200, { code: 0, message: 'success', data: data.slice(0, limit), total: data.length })
  }
  if (route === 'GET /demo/v1/customers') {
    return reply(200, { data: orders.map(({ customer, city }, i) => ({ id: 1001 + i, name: customer, city })) })
  }
  if (route === 'GET /demo/v1/health') return reply(200, { service: 'ApiDesk Demo', healthy: true })
  if (route === 'GET /demo/v1/products') return reply(200, {
    data: [{ id: 'P101', name: '晨雾机械键盘', price: 599 }, { id: 'P102', name: '山谷手冲壶', price: 268.5 }],
  })
  const order = orders.find(item => path === '/demo/v1/orders/' + item.order_no)
  if (order && req.method === 'GET') return reply(200, { data: order })
  if (order && req.method === 'DELETE') return reply(200, { deleted: order.order_no, simulated: true })
  if ((order && req.method === 'PATCH') || ['POST /demo/v1/orders', 'POST /demo/v1/products'].includes(route)) {
    try {
      const data = await readDemoInput(req)
      return reply(order ? 200 : 201, { data: { ...order, ...data }, simulated: true })
    } catch {
      return reply(400, { error: '请提交 64 KiB 以内的 JSON 对象或 URL 编码表单' })
    }
  }
  return reply(404, { error: '未找到示例接口，请检查路径和方法' })
}
