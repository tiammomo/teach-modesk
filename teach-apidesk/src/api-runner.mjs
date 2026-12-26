import { linkIssue, transfers } from './api-links.mjs'
import { compile, methods, sensitiveName } from './api-model.mjs'
import { createChecks, evaluateChecks, parsePayload } from './response-checks.mjs'

export const requestLimit = 30
const credential = '含认证或敏感字段，请单独发送'
const invalid = '请检查地址、环境和请求配置'
const tooLarge = '请求体超过 512 KiB，请缩小后再试'
const maxBody = 512 * 1024
const maxMessage = 4 * 1024 * 1024
const encoded = new TextEncoder()
const variable = '批量运行只允许地址前缀变量 baseUrl'
const authValue = /\b(?:bearer|basic)\s+\S+/i
const privateName = key => sensitiveName(key) || /^(?:auth|jwt|session|passwd|access[-_]?key|x[-_]?auth|refresh[-_]?key)$/i.test(key.trim())

function validRules(rules) {
  return /^[1-5](?:\d\d|xx)$/i.test(rules.status.trim()) && rules.fields.length <= 20 && rules.fields.every(field => {
    if (!field.path.startsWith('/') || field.path.length > 512 || /~(?![01])/.test(field.path)) return false
    if (field.operator === 'exists') return true
    if (field.operator !== 'equals' || field.expected.length > 1024) return false
    try {
      const value = JSON.parse(field.expected)
      return value === null || (typeof value !== 'object' && !(typeof value === 'number' && Math.abs(value) > Number.MAX_SAFE_INTEGER))
    } catch { return false }
  })
}

// compile() has validated JSON syntax. Scan the original string tokens so
// escaped and duplicate properties cannot hide an earlier sensitive value.
function privateJSON(body) {
  const strings = /("(?:[^"\\]|\\.)*")\s*(:)?/g
  let match
  while ((match = strings.exec(body))) {
    const text = JSON.parse(match[1])
    if (match[2] ? privateName(text) : authValue.test(text)) return true
  }
  return false
}

function validateRows(rows, headers) {
  let length = 0, count = 0
  for (const { enabled, key, value } of rows) {
    if (!enabled || !key) continue
    length += key.length + value.length
    if (headers && ++count > 80) return '最多支持 80 个请求头'
    if (length > (headers ? maxMessage : maxBody)) return headers ? '请求头过大' : tooLarge
    if (key.includes('{{') || value.includes('{{')) return variable
    if (privateName(key) || authValue.test(value)) return credential
    if (!headers) continue
    if (!/^(accept|accept-language|content-type|cache-control)$/i.test(key.trim())) return '自定义请求头请单独发送'
    if (/[^\t\x20-\x7e\x80-\xff]/.test(value)) return '请检查请求头中的换行或非法字符'
  }
}

// Keep the same payload that was checked, without copying response bodies,
// inactive text drafts, disabled rows, notes or other environment variables.
function prepare({ spec, checks = createChecks(spec.id), busy }, variables, origin) {
  const meta = { method: spec.method, name: spec.name }
  const block = blocked => ({ info: { ...meta, blocked } })
  if (busy) return block('标签正在发送请求')
  try {
    if (!validRules(checks)) return block('请先完善标签中的校验规则')
    const url = spec.url.trim()
    const templated = /^\{\{baseUrl\}\}(?:\/|$|\?)/.test(url)
    const suffix = templated ? url.slice('{{baseUrl}}'.length) : url
    if (spec.auth !== '无需认证' || spec.user || spec.password || spec.token) return block(credential)
    if (suffix.includes('{{')) return block(variable)
    if (suffix.length > 8192 || /[\\\s#]/.test(url)) return block(invalid)
    const env = templated ? variables.filter(v => v.enabled && v.key === 'baseUrl') : []
    if (templated && (env.length !== 1 || env[0].value.length > 8192 || /[?#\\\s{}]/.test(env[0].value))) return block(invalid)
    const headerIssue = validateRows(spec.headers, true)
    if (headerIssue) return block(headerIssue)
    if (!['GET', 'HEAD'].includes(spec.method) && spec.bodyType !== '无') {
      if (spec.bodyType === '表单') {
        const formIssue = validateRows(spec.form, false)
        if (formIssue) return block(formIssue)
      } else {
        if (spec.bodyType !== 'JSON') return block('自由文本请单独发送')
        if (spec.body.length > maxBody) return block(tooLarge)
        if (spec.body.includes('{{')) return block(variable)
      }
    }
    const payload = compile(spec, env)
    const target = new URL(payload.url)
    const fullPath = decodeURIComponent(target.pathname)
    if (sensitiveName(fullPath) || authValue.test(fullPath)) return block(credential)
    for (const [key, value] of target.searchParams) {
      if (privateName(key) || authValue.test(value)) return block(credential)
    }
    if (!Number.isInteger(payload.timeoutMs)) return block('请将超时精确到整毫秒')
    if (payload.headers.length > 80) return block('最多支持 80 个请求头，包含自动添加的类型')
    if (payload.body) {
      if (encoded.encode(payload.body).length > maxBody) return block(tooLarge)
      if (spec.bodyType === 'JSON' && privateJSON(payload.body)) return block(credential)
    }
    if (encoded.encode(JSON.stringify(payload)).length > maxMessage) return block('请求总大小超过 4 MiB')
    const external = target.origin !== origin || !target.pathname.startsWith('/demo/')
    // An environment can carry a private path prefix even on the local host.
    // Only the built-in example prefix is public. Keep the resolved origin
    // visible so the operator can tell which server will receive this request.
    let path = target.pathname
    if (templated && env[0].value !== origin + '/demo') {
      const part = suffix.split('?')[0]
      path = (path === part ? '' : '/…') + part
    }
    return {
      payload,
      info: { ...meta, external, target: target.origin + path, expected: checks.status.trim(), total: checks.fields.length + 1 },
      checks: { status: checks.status, fields: checks.fields.map(({ path, operator, expected }) =>
        ({ path, operator, expected: operator === 'equals' ? expected : '' })) },
    }
  } catch { return block(invalid) }
}

export function inspect(entry, variables, origin) {
  return prepare(entry, variables, origin).info
}

// A cancelled request must not keep the dialog locked if the local service
// hasn't responded. An eventual late reply cannot change the report.
async function dispatch(send, payload, controller) {
  const { signal } = controller
  let onAbort
  const cancelled = new Promise((_, reject) => { onAbort = () => reject(signal.reason) })
  signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), payload.timeoutMs + 5000)
  try {
    const sent = new Promise(resolve => resolve(send(payload, signal)))
    return await Promise.race([cancelled, sent])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}

export function planRun(entries, variables, origin) {
  if (!entries.length) throw new Error('请选择请求')
  if (entries.length > requestLimit) throw new Error('请求数量超出限制')
  const queue = entries.map(entry => {
    const item = prepare(entry, variables, origin)
    if (item.info.blocked) throw new Error(item.info.blocked)
    return item
  })
  const external = queue.some(item => item.info.external)
  const write = queue.some(item => item.info.method !== 'GET')
  const results = queue.map(({ info }) => ({ ...info, state: 'waiting' }))
  const read = () => results.map(row => ({ ...row, failed: [...(row.failed || [])] }))
  let started = false
  let stopped = false
  let controller
  const skipped = new Set()
  function move(i, j) {
    if (started || stopped || !queue[i] || !queue[j]) return
    queue.splice(j, 0, ...queue.splice(i, 1))
    results.splice(j, 0, ...results.splice(i, 1))
  }
  function stop() {
    stopped = true
    controller?.abort()
  }
  function skip(i) {
    if (!started || !['waiting','running'].includes(results[i]?.state)) return
    skipped.add(i)
    if (results[i].state === 'running') controller.abort()
    else results[i].state = 'skipped'
  }
  const validateLinks = links => linkIssue(queue, links)
  async function run(send, { allowExternal, allowWrite, stopOnFailure = true, update = () => {}, links = [] } = {}) {
    if (started || stopped || (external && allowExternal !== true) || (write && allowWrite !== true))
      throw new Error('请重新核对运行计划和目标')
    const issue = validateLinks(links)
    if (issue) throw new Error(issue)
    const flow = transfers(links)
    started = true
    for (let i = 0; i < queue.length; i++) {
      const row = results[i]
      const { payload, checks } = queue[i]
      queue[i] = null
      if (stopped || skipped.has(i)) { row.state = 'skipped'; continue }
      const input = flow.apply(i, payload)
      if (input.error || (input.count && encoded.encode(JSON.stringify(input.payload)).length > maxMessage)) {
        row.state = 'error'
        row.reason = input.error || '传值后的请求过大，未发送'
        if (stopOnFailure) stopped = true
        update(read())
        continue
      }
      if (input.count) row.linked = input.count
      controller = new AbortController()
      const { signal } = controller
      row.state = 'running'
      update(read())
      const start = performance.now()
      try {
        if (signal.aborted) continue
        const response = await dispatch(send, input.payload, controller)
        if (signal.aborted) continue
        if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) throw new Error()
        const captured = flow.needsResponse(i)
        const parsed = checks.fields.length || captured ? parsePayload(response) : null
        const result = evaluateChecks(checks, response.status, parsed)
        row.status = response.status
        row.failed = result.rows.flatMap((check, index) => check.pass ? [] : [index])
        row.state = row.failed.length ? 'failed' : 'passed'
        if (row.state === 'passed' && captured) flow.capture(i, parsed)
      } catch (error) {
        row.state = 'error'
        if (!signal.aborted) row.reason = error?.status === 403 ? '本地会话已过期，请重新验证' : '请检查地址、网络和超时设置'
      } finally {
        row.ms = Math.round(performance.now() - start)
        if (signal.aborted) {
          if (signal.reason?.name === 'TimeoutError') row.reason = '等待本地服务超时'
          else row.state = 'cancelled'
        }
        controller = undefined
        if (stopOnFailure && ['failed','error'].includes(row.state)) stopped = true
        update(read())
      }
    }
    return read()
  }
  return { read, move, run, skip, stop, external, write, validateLinks }
}

// Even user-provided labels, hosts, check values and error messages stay out.
export function exportReport(results) {
  const items = results.map(({ method, state, ms, status, total, failed }, i) => ({
    index: i + 1, method: methods.includes(method) ? method : undefined,
    state: ['passed','failed','error','skipped','cancelled'].includes(state) ? state : undefined,
    ms: Number.isInteger(ms) ? ms : undefined, status: Number.isInteger(status) ? status : undefined,
    checks: Number.isInteger(total) ? total : undefined, failed: failed?.filter(Number.isInteger),
  }))
  return JSON.stringify({ version: 1, items }, null, 2)
}
