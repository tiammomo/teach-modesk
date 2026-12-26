import { request, field, methods, parseParams, withParams, sensitiveName, formatJSON } from './api-model.mjs'

export const importLimits = { bytes: 1024 * 1024, entries: 300, tabs: 12, collection: 100 }
const encode = new TextEncoder()
const control = /[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/
const secret = /(?:\b(?:basic|bearer)\s+\S|-----BEGIN .*PRIVATE KEY|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:password|token|secret|api[-_]?key)\s*[=:])/i
const privateKey = key => sensitiveName(key) || /(?:^|[-_. ])(?:key|auth|jwt|pwd|session|accesskey|passwd|csrf|xsrf|sign|sig|密钥|密码)(?:$|[-_. ])/i.test(key)
// Only the tokenizer can create these wrappers. A similarly shaped object in
// a document remains an ordinary object, never a raw JSON insertion point.
class NumberToken {
  constructor(source) { this.source = source }
  toString() { return this.source }
}
const object = x => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof NumberToken)
const text = value => typeof value === 'string' ? value.trim() : ''
const title = (value, fallback) => {
  const s = text(value)
  return (!s || control.test(s) || secret.test(s) || /[{}]|:\/\//.test(s) ? fallback : s).slice(0,60)
}
const tooBig = '文档超过 1 MiB，请选择更小的 JSON 文件。'
const invalid = '请提供有效的 UTF-8 JSON 文档。'
const reference = '仅支持文档内的本地引用，无法解析的引用已跳过。'
const placeholder = '请在发送前替换地址中的单花括号占位符。'
const missing = '部分值需要手动填写并启用。'
const redacted = '已移除认证、Cookie 或疑似敏感值。'
const noBody = '请求体缺少可用示例或含敏感内容，已留空，请手动补充。'
class Skip extends Error {}
function skip(message) { throw new Skip(message) }

export async function readDocumentFile(file) {
  if (!file || file.size > importLimits.bytes) throw new Error(tooBig)
  let content
  try { content = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()) }
  catch { throw new Error(invalid) }
  return parseDocument(content)
}

// Validate first, then check every original key, including escaped spellings.
// Reject duplicates instead of silently selecting the last destination or body.
function parseJSON(source) {
  let parsed
  try { parsed = JSON.parse(source) } catch { throw new Error(invalid) }
  // Walk validated tokens in source order, not Object.keys order. Restore
  // the original spelling of all numbers (including decimals and exponents)
  // before extracting examples, defaults or individual parameter values.
  const stack = []
  const tokens = /("(?:[^"\\]|\\.)*")\s*(:)?|[{}\[\]]|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  let match, count = 0
  while ((match = tokens.exec(source))) {
    if (++count > 90000 || stack.length > 64) throw new Error('JSON 结构过深或字段过多，请拆分文档。')
    const frame = stack.at(-1)
    if (match[2]) {
      const key = JSON.parse(match[1])
      if (frame.keys.has(key)) throw new Error('JSON 中有重名字段，请先消除歧义。')
      frame.keys.add(key)
      frame.key = key
    } else if (match[0] === ']' || match[0] === '}') {
      stack.pop()
    } else {
      const key = frame && (Array.isArray(frame.node) ? frame.index++ : frame.key)
      const node = frame ? frame.node[key] : parsed
      if (match[0] === '[' || match[0] === '{') {
        stack.push({node,keys:new Set(),index:0})
      } else if (typeof node === 'number') {
        const token = new NumberToken(match[0])
        if (frame) frame.node[key] = token
        else parsed = token
      }
    }
  }
  return parsed
}

function exampleJSON(value) {
  if (value instanceof NumberToken) return value.source
  if (Array.isArray(value)) return '[' + value.map(exampleJSON).join(',') + ']'
  if (object(value)) return '{' + Object.entries(value)
    .map(([key,item]) => JSON.stringify(key) + ':' + exampleJSON(item)).join(',') + '}'
  return JSON.stringify(value)
}

function local(doc, node, warnings, siblings) {
  const seen = new Set()
  while (object(node) && Object.hasOwn(node, '$ref')) {
    const ref = text(node.$ref)
    if (!ref.startsWith('#/') || seen.size >= 10 || seen.has(ref) || ref.length > 512) {
      warnings.add(reference)
      return
    }
    seen.add(ref)
    siblings?.push(node)
    node = doc
    for (const token of ref.slice(2).split('/')) {
      const key = token.replaceAll('~1','/').replaceAll('~0','~')
      if (!object(node) || !Object.hasOwn(node,key)) {
        warnings.add(reference)
        return
      }
      node = node[key]
    }
  }
  return object(node) ? node : undefined
}

function list(items, limit = 100) {
  if (items == null) return []
  if (!Array.isArray(items) || items.length > limit) skip('字段格式有误或参数数量过多。')
  return items
}

function address(raw, warnings) {
  if (!raw || raw.length > 8192 || /[\\#\s]/.test(raw) || control.test(raw) || raw.startsWith('//'))
    skip('地址为空、过长或包含不支持的字符。')
  let path = raw.split('?')[0]
  if (path.startsWith('/')) {
    warnings.add('相对路径将使用当前环境的 baseUrl。')
    path = '{{baseUrl}}' + path
  }
  const prefix = /^\{\{baseUrl\}\}(?=\/|$)/.test(path) ? '{{baseUrl}}' : ''
  let suffix = path.slice(prefix.length)
    .replace(/\{\{([\w.-]+)\}\}/g,'{$1}')
    .replace(/\/:([\w.-]+)(?=\/|$)/g,'/{$1}')
  const sample = suffix.replace(/\{[\w.-]+\}/g,'example')
  if (/[{}]/.test(sample)) skip('地址模板无法安全转换。')
  if (sample !== suffix) warnings.add(placeholder)
  const synthetic = prefix ? 'https://example.invalid' + sample :
    /^\{[\w.-]+\}(?:\/|$)/.test(suffix) ? sample.replace(/^example/, 'https://example.invalid') : sample
  if (!/^https?:\/\/[^/]/i.test(synthetic) || !URL.canParse(synthetic)) skip('仅支持 HTTP(S) 地址或可替换的地址模板。')
  const parsed = new URL(synthetic)
  if (parsed.username || parsed.password || synthetic.split('/')[2].includes('@')) skip('地址含登录凭据，已阻止导入。')
  let decoded
  try { decoded = decodeURIComponent(parsed.pathname) } catch { skip('地址编码无效。') }
  if (secret.test(decoded) || control.test(decoded)) skip('地址可能包含敏感信息。')
  return prefix + suffix
}

const keyName = key => text(key).normalize('NFKC').toLowerCase()
const credentialText = value => value instanceof NumberToken ? value.source : text(value)
const newRules = () => ({
  names:new Set(), values:new Set(), variables:new Map(), nameVars:new Set(), valueVars:new Set(),
})

function protectedField(key, value, rules) {
  const name = keyName(key)
  if (privateKey(name) || rules.names.has(name) || rules.values.has(credentialText(value))) return true
  if (!name.includes('%')) return false
  try {
    const decoded = keyName(decodeURIComponent(name))
    return privateKey(decoded) || rules.names.has(decoded)
  } catch { return true }
}

// Keep the union of declared credential fields on the path to this item.
// Overrides (including noauth) cannot make a copied literal safe. A sibling
// folder gets its own scope. Document variables are only used for exclusion.
function postmanRules(parent, item) {
  const auth = item?.auth
  const vars = item?.variable
  if (!object(auth) && !Array.isArray(vars)) return parent
  const rules = {
    names:new Set(parent.names), values:new Set(parent.values), variables:new Map(parent.variables),
    nameVars:new Set(parent.nameVars), valueVars:new Set(parent.valueVars),
  }
  if (Array.isArray(vars)) {
    for (const variable of vars) {
      const key = text(variable?.key)
      const value = credentialText(variable?.value)
      if (!key || !value) continue
      rules.variables.set(key,value)
      if (rules.nameVars.has(key)) rules.names.add(keyName(value))
      if (rules.valueVars.has(key) || keyName(variable.type)==='secret') rules.values.add(value)
    }
  }
  if (!object(auth)) return rules
  for (const kind of ['apikey','apiKey','bearer','basic','oauth2']) {
    const data = auth[kind] ?? (kind==='apikey' && keyName(auth.type)==='apikey' ? auth : null)
    const pairs = Array.isArray(data) ? data : object(data)
      ? Object.entries(data).map(([key,value]) => ({key,value})) : []
    for (const pair of pairs) {
      const key = keyName(pair?.key)
      const raw = credentialText(pair?.value)
      const variable = raw.match(/^\{\{([\w.-]+)\}\}$/)
      const value = variable ? rules.variables.get(variable[1]) : raw
      if (kind.toLowerCase()==='apikey' && (key==='key' || key==='name')) {
        if (variable) rules.nameVars.add(variable[1])
        if (value) rules.names.add(keyName(value))
      } else if (/^(value|token|password|access_?token|refresh_?token|client_?secret)$/.test(key)) {
        if (variable) rules.valueVars.add(variable[1])
        if (value) rules.values.add(value)
      }
    }
  }
  return rules
}

function pair(key, value, enabled, warnings, rules, header = false) {
  key = text(key)
  if (!key || key.length > 200 || /[{}]/.test(key) || control.test(key) || protectedField(key,value,rules) || secret.test(key)) {
    warnings.add(redacted)
    return
  }
  if (header && !/^[A-Za-z0-9_-]+$/.test(key)) { warnings.add(missing); return }
  const raw = value instanceof NumberToken || ['string','boolean'].includes(typeof value) ? String(value) : null
  if (raw && secret.test(raw)) { warnings.add(redacted); return }
  if (raw === null || control.test(raw) || raw.includes('{{') || raw.length > 4096 ||
      (header && (!/^(accept|content-type|accept-language|cache-control)$/i.test(key) || /[^\x20-\x7e]/.test(raw)))) {
    warnings.add(missing)
    return field(key,'',false)
  }
  return field(key,raw,enabled)
}
function addRows(spec, rows, warnings, type, rules) {
  const target = spec[type]
  for (const row of list(rows)) {
    const item = pair(row?.key,row?.value,!row?.disabled,warnings,rules,type==='headers')
    if (item) target.push(item)
  }
  if (target.length > (type==='headers' ? 80 : 100)) skip('参数或请求头数量过多。')
}

function safeExample(value, rules, depth = 0) {
  if (depth > 32) return false
  if (value instanceof NumberToken) return !rules.values.has(value.source)
  if (typeof value === 'string') return !secret.test(value) && !value.includes('{{') && !rules.values.has(credentialText(value))
  if (value && typeof value === 'object') {
    return Object.entries(value).every(([key,item]) => !protectedField(key,item,rules) && !key.includes('{{') && safeExample(item,rules,depth+1))
  }
  return value !== undefined
}

function body(spec, value, warnings, rules, raw = false) {
  spec.bodyType = 'JSON'
  try {
    const sample = raw ? parseJSON(value) : value
    if (safeExample(sample,rules)) {
      const source = raw ? value : exampleJSON(value)
      if (source.length <= 128 * 1024) {
        spec.body = formatJSON(source)
        return
      }
    }
  } catch { /* Unusable examples stay empty. Never fall back to raw content. */ }
  warnings.add(noBody)
}

function postman(spec, input, warnings, rules) {
  const url = input.url
  let raw = text(url) || text(url?.raw)
  if (!raw && object(url)) {
    const host = Array.isArray(url.host) ? url.host.join('.') : text(url.host)
    const path = Array.isArray(url.path) ? url.path.join('/') : text(url.path)
    if (host && (url.protocol || host.startsWith('{{')))
      raw = (url.protocol ? url.protocol + '://' : '') + host + (url.port ? ':' + url.port : '') + '/' + path
  }
  spec.url = address(raw,warnings)
  addRows(spec, url?.query ?? parseParams(raw), warnings, 'params',rules)
  if (typeof input.header === 'string') warnings.add('已忽略字符串格式的请求头。')
  else addRows(spec,input.header,warnings,'headers',rules)
  const payload = input.body
  if (!payload || payload.disabled || ['GET','HEAD'].includes(spec.method)) return
  if (payload.mode === 'urlencoded') {
    spec.bodyType = '表单'
    addRows(spec,payload.urlencoded,warnings,'form',rules)
  } else if (payload.mode === 'raw') body(spec,payload.raw,warnings,rules,true)
  else skip('文件、multipart 和脚本型请求体请单独配置。')
}

// Explicit examples may contain write-only fields under harmless names.
// Bound reference traversal independently of JSON nesting and request count.
function guardedSchema(doc, input, warnings, seen = new Set()) {
  // In OpenAPI 3.1 every schema along a $ref chain can add constraints.
  const siblings = []
  const target = local(doc,input,warnings,siblings)
  if (!target) return true
  for (const schema of [...siblings,target]) {
    if (seen.has(schema)) continue
    if (schema.writeOnly || keyName(schema.format)==='password' || seen.size >= 100 || schema.$dynamicRef) return true
    seen.add(schema)
    for (const key of ['items','additionalProperties','unevaluatedProperties','additionalItems',
      'unevaluatedItems','contains','propertyNames','if','then','else','not','contentSchema']) {
      if (object(schema[key]) && guardedSchema(doc,schema[key],warnings,seen)) return true
    }
    for (const key of ['allOf','anyOf','oneOf','prefixItems','items']) {
      if (key==='items' && !Array.isArray(schema.items)) continue
      for (const member of list(schema[key])) {
        if (guardedSchema(doc,member,warnings,seen)) return true
      }
    }
    for (const key of ['properties','patternProperties','dependentSchemas']) {
      if (!object(schema[key])) continue
      const entries = Object.entries(schema[key])
      if (entries.length>100) return true
      for (const [name,child] of entries) {
        if (privateKey(name) || guardedSchema(doc,child,warnings,seen)) return true
      }
    }
  }
  return false
}

function example(doc, entry, warnings) {
  if (entry.schema && guardedSchema(doc,entry.schema,warnings)) {
    warnings.add(redacted)
    return
  }
  if (Object.hasOwn(entry,'example')) return entry.example
  if (object(entry.examples)) {
    const key = Object.keys(entry.examples)[0]
    if (key) return local(doc,entry.examples[key],warnings)?.value
  }
  const schema = local(doc,entry.schema,warnings)
  if (!schema || schema.writeOnly || schema.format==='password') return
  if (Object.hasOwn(schema,'example')) return schema.example
  if (Array.isArray(schema.examples)) return schema.examples[0]
  return schema.default
}
function openapi(spec, doc, path, route, op, warnings, rules) {
  const servers = list(op.servers ?? route.servers ?? doc.servers)
  if (servers.length > 1) warnings.add('已采用第一个服务地址。')
  if (!path.startsWith('/') || /[?#]/.test(path)) skip('路径格式不受支持。')
  const server = text(servers[0]?.url)
  if (/[?#]/.test(server) || (servers.length && !server)) skip('服务地址不完整或包含查询参数。')
  spec.url = address(server.replace(/\/$/,'') + path,warnings)
  if (op.security?.length || doc.security?.length) warnings.add(redacted)
  const params = new Map()
  for (const source of [...list(route.parameters),...list(op.parameters)]) {
    const p = local(doc,source,warnings)
    if (p && typeof p.name === 'string') params.set(p.in + ':' + p.name,p)
  }
  for (const p of params.values()) {
    if (p.in === 'path') continue
    if (!['query','header'].includes(p.in)) { warnings.add(redacted); continue }
    const type = p.in === 'query' ? 'params' : 'headers'
    const value = example(doc,p,warnings)
    const row = pair(p.name,value,true,warnings,rules,type==='headers')
    if (row) {
      if (p.required) row.note = '必填'
      spec[type].push(row)
    }
  }
  if (spec.params.length>100 || spec.headers.length>80) skip('参数或请求头数量过多。')
  if (!op.requestBody || ['GET','HEAD'].includes(spec.method)) return
  const payload = local(doc,op.requestBody,warnings)
  const content = payload?.content
  const json = content?.['application/json']
  const media = json || content?.['application/x-www-form-urlencoded']
  if (!object(media)) {
    if (payload) skip('暂不支持此请求体类型。')
    return body(spec,undefined,warnings,rules)
  }
  const sample = example(doc,media,warnings)
  if (json) return body(spec,sample,warnings,rules)
  spec.bodyType = '表单'
  if (object(sample)) addRows(spec,Object.entries(sample).map(([key,value]) => ({key,value})),warnings,'form',rules)
  else warnings.add(missing)
}

export function parseDocument(source) {
  if (typeof source !== 'string' || !source.trim()) throw new Error(invalid)
  if (source.length > importLimits.bytes || encode.encode(source).length > importLimits.bytes) throw new Error(tooBig)
  const doc = parseJSON(source.replace(/^\uFEFF/,''))
  const isOpen = /^3\.\d+\.\d+/.test(text(doc?.openapi)) && object(doc?.paths)
  const isPost = /\/v2\.1(?:\.0)?\/collection\.json$/.test(text(doc?.info?.schema)) && Array.isArray(doc?.item)
  if (isOpen === isPost) throw new Error('无法识别格式，请选择 Postman Collection v2.1 或 OpenAPI 3 的 JSON 文件。')
  const format = isOpen ? 'OpenAPI 3' : 'Postman v2.1'
  const name = title(isOpen ? doc.info?.title : doc.info.name,format)
  const entries = []
  const notices = new Set()
  let size = 0
  function add(label, method, group, read) {
    if (entries.length >= importLimits.entries) throw new Error('最多预览 300 个接口，请先拆分文档。')
    const id = entries.length
    const name = title(label, '接口 ' + (id+1))
    const verb = text(method).toUpperCase()
    const warnings = new Set()
    try {
      if (!methods.includes(verb)) skip('不支持此请求方法。')
      const spec = request(name,verb)
      spec.group = ('导入 · ' + group).slice(0,40)
      spec.documentSource = format
      spec.headers = []
      read(spec,warnings)
      // Always rebuild the query from the filtered rows. Never retain raw URLs.
      spec.url = withParams(spec.url,spec.params)
      if (spec.url.length > 8192 || spec.url.includes('{{','{{baseUrl}}'.length)) skip('地址过长或包含不受支持的变量。')
      size += encode.encode(JSON.stringify(spec)).length
      if (size > 2*1024*1024) throw new Error('展开后的请求总量超过 2 MiB，请拆分文档。')
      entries.push({ id, name, method:verb, spec, warnings:[...warnings] })
    } catch (err) {
      if (err instanceof Skip || err instanceof URIError || err instanceof TypeError) {
        entries.push({ id, name, method:methods.includes(verb) ? verb : '—', blocked: err instanceof Skip ? err.message : '请求格式不受支持。' })
      } else throw err
    }
  }
  if (isPost) {
    function walk(folder,group,parent) {
      const inherited = postmanRules(parent,folder)
      if (folder.auth || folder.variable?.length || folder.event?.length) notices.add('已忽略集合级认证、变量值和脚本。')
      for (const item of folder.item) {
        if (Array.isArray(item?.item)) walk(item,title(item.name,group),inherited)
        else {
          const input = typeof item?.request === 'string' ? {method:'GET',url:item.request} : item?.request
          add(item?.name,input?.method,group,(spec,warnings) => {
            if (item.auth || input.auth) warnings.add(redacted)
            if (item.event?.length || input.event?.length) warnings.add('已忽略脚本。')
            postman(spec,input,warnings,postmanRules(postmanRules(inherited,item),input))
          })
        }
      }
    }
    walk(doc,name,newRules())
  } else {
    const rules = newRules()
    for (const source of Object.values(doc.components?.securitySchemes ?? {})) {
      const scheme = local(doc,source,notices)
      if (keyName(scheme?.type) === 'apikey') rules.names.add(keyName(scheme.name))
    }
    for (const [path,source] of Object.entries(doc.paths)) {
      const route = local(doc,source,notices)
      if (!route) continue
      for (const [method,op] of Object.entries(route)) {
        if (![...methods,'TRACE'].includes(method.toUpperCase())) continue
        add(op?.summary || op?.operationId,method,title(op?.tags?.[0],name),(spec,warnings) => {
          if (!object(op)) skip('接口配置有误。')
          openapi(spec,doc,path,route,op,warnings,rules)
        })
      }
    }
  }
  if (!entries.length) throw new Error(notices.has(reference) ? reference : '文档中没有可识别的接口。')
  return {name,format,entries,notices:[...notices]}
}

// Fictional endpoints served by ApiDesk's built-in demo service.
export const exampleDocs = {
  postman: {
    info: { name:'墨圆商店 · 订单服务', schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [
      {name:'交易中心', item:[
        {name:'已完成订单', request:{method:'GET',url:'{{baseUrl}}/v1/orders?status=completed&limit=3'}},
        {name:'订单明细', request:{method:'GET',url:'{{baseUrl}}/v1/orders/MO20261208108'}},
        {name:'新建订单', request:{method:'POST',url:'{{baseUrl}}/v1/orders',body:{mode:'raw',raw:'{"customer":"林知夏","city":"杭州","amount":599}'}}},
        {name:'修改物流状态', request:{method:'PATCH',url:'{{baseUrl}}/v1/orders/:orderId',body:{mode:'raw',raw:'{"status":"shipping"}'}}},
      ]},
      {name:'服务状态',request:{method:'GET',url:'{{baseUrl}}/v1/health'}},
    ],
  },
  openapi: {
    openapi:'3.1.0', info:{title:'墨圆商店 · 商品服务',version:'1.0'},
    servers:[{url:'/v1'}],
    paths:{
      '/products': {
        get:{summary:'商品目录', tags:['商品服务']},
        post:{summary:'新增商品', tags:['商品服务'], requestBody:{content:{'application/json':{example:{name:'晨雾机械键盘',price:599}}}}},
      },
      '/customers':{get:{summary:'会员列表',tags:['客户服务']}},
      '/orders':{get:{summary:'按状态查订单',tags:['交易中心'],parameters:[{$ref:'#/components/parameters/status'}]}},
      '/orders/{orderId}':{get:{summary:'按订单号查询',tags:['交易中心']}},
      '/health':{get:{summary:'服务健康状态'}},
    },
    components:{parameters:{status:{name:'status',in:'query',schema:{type:'string',example:'shipping'}}}},
  },
}
