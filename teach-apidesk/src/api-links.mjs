import { sensitiveName } from './api-model.mjs'
import { atPath } from './response-checks.mjs'

// No scripts, variable interpolation, dynamic hosts or path rewriting. The only
// destination is a named query parameter on a later, reviewed, same-origin GET.
export const linkLimit = 30
const privateField = name => sensitiveName(name) ||
  /auth|jwt|session|passw|api[-_]?key|access[-_]?key|refresh[-_]?key|password|csrf|^key$|^__proto__$|^constructor$|^prototype$/i.test(name)
const reason = '来源请求未通过或已跳过，未发送'
const unsafe = '响应取值失败，需使用非敏感短文本、布尔值或安全整数，未发送'

export function linkIssue(queue, links) {
  if (!Array.isArray(links) || links.length > linkLimit) return '最多添加 30 条传值规则'
  const used = new Set()
  for (const [i, link] of links.entries()) {
    const { from, path, to, key } = link || {}
    const prefix = '传值 ' + (i + 1) + ' · '
    if (!Number.isInteger(from) || !Number.isInteger(to) || !queue[from] || !queue[to] || from >= to)
      return prefix + '来源必须排在目标之前'
    const source = queue[from], target = queue[to]
    if (source.payload.method === 'HEAD' || target.payload.method !== 'GET')
      return prefix + '来源需有响应体，目标仅支持 GET'
    if (source.info.external !== target.info.external ||
        new URL(source.payload.url).origin !== new URL(target.payload.url).origin)
      return prefix + '请使用相同协议、主机和端口的请求'
    if (typeof path !== 'string' || !path.startsWith('/') || path.length > 512 || /~(?![01])|[\u0000-\u001f]/.test(path))
      return prefix + '填写 JSON Pointer，如 /data/0/id'
    if (typeof key !== 'string' || !/^[a-zA-Z_][\w.-]{0,63}$/.test(key))
      return prefix + '查询参数名需以字母或下划线开头，最多 64 个字符'
    if (path.split('/').some(part => privateField(part.replaceAll('~1', '/').replaceAll('~0', '~'))) || privateField(key))
      return prefix + '请勿传递敏感字段'
    if (used.has(to + '/' + key)) return prefix + '目标查询参数重复'
    used.add(to + '/' + key)
  }
  return ''
}

function extract(payload, path) {
  if (payload.error) return { error: '响应取值失败，' + payload.error + '，未发送' }
  const { error, value } = atPath(payload.value, path)
  if (error) return { error: '响应取值失败，' + error + '，未发送' }
  if (typeof value === 'boolean' || Number.isSafeInteger(value)) return { value: String(value) }
  if (typeof value !== 'string' || !value.trim() || value.length > 128 ||
      /[\p{Cc}\p{Cf}\p{Cs}]|\b(?:bearer|basic)\s|-----BEGIN|[\w-]{32,}|^eyJ[\w-]+\.|(?:ghp|sk|github_pat)[_-]/iu.test(value) ||
      sensitiveName(value)) return { error: unsafe }
  return { value }
}

// The closure lives for one invocation only. Cache just the requested scalar,
// never an entire response, and discard each transfer on consumption.
export function transfers(links) {
  const rules = links.map(({ from, path, to, key }) => ({ from, path, to, key, result: { error: reason } }))
  return {
    needsResponse(i) {
      return rules.some(rule => rule.from === i)
    },
    capture(i, payload) {
      for (const rule of rules) if (rule.from === i) rule.result = extract(payload, rule.path)
    },
    apply(i, payload) {
      const incoming = rules.filter(rule => rule.to === i)
      if (!incoming.length) return { payload, count: 0 }
      const url = new URL(payload.url)
      for (const rule of incoming) {
        const { error, value } = rule.result
        rule.result = null
        if (error) return { error }
        url.searchParams.set(rule.key, value)
      }
      if (url.href.length > 8192) return { error: '传值后的地址过长，未发送' }
      return { payload: { ...payload, url: url.href }, count: incoming.length }
    },
  }
}
