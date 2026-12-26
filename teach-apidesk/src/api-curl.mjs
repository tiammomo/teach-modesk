import { compile, field, methods, request } from './api-model.mjs'

const files = '不支持读取文件、标准输入、配置文件或上传附件，请直接粘贴正文。'
const shell = '只接受一条静态 cURL 命令，不支持管道、变量、命令替换或重定向。'
const managed = /^(host|connection|content-length|transfer-encoding|expect|te|trailer|keep-alive|upgrade|proxy-authorization|proxy-connection)$/i

// Deliberately limited grammar for "Copy as cURL (bash)" and ApiDesk exports.
// No subprocess, evaluation, file access, environment lookup or network calls.
function words(source) {
  const out = []
  let word = ''
  let quote = ''
  let active = false
  const finish = () => {
    if (active) out.push(word)
    if (out.length > 640) throw new Error('命令参数过多。')
    word = ''
    active = false
  }
  const text = source.trim().replaceAll('\r\n', '\n')
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(text)) throw new Error('命令包含不支持的控制字符。')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote && ch === quote) { quote = ''; continue }
    if (quote !== "'") {
      if (ch === '\\') {
        const next = text[++i]
        if (next === undefined) throw new Error('请补全反斜线后的内容。')
        if (next === '\n') continue
        if (quote === '"' && !/["$\\\x60]/.test(next)) word += '\\'
        active = true
        word += next
        continue
      }
      if (/[$\x60]/.test(ch)) throw new Error(shell)
    }
    if (!quote) {
      if (ch === ' ' || ch === '\t') { finish(); continue }
      if (/[\n;|&<>()]/.test(ch)) throw new Error(shell + ' 含 & 的 URL 请用引号包裹。')
      if (ch === '"' || ch === "'") { active = true; quote = ch; continue }
    }
    word += ch
    active = true
  }
  if (quote) throw new Error('引号未闭合，请检查命令。')
  finish()
  return out
}

const options = new Map([
  ['-X', '--request'], ['-H', '--header'], ['-d', '--data'], ['-u', '--user'],
  ['-A', '--user-agent'], ['-b', '--cookie'], ['-e', '--referer'], ['-m', '--max-time'],
])
const passthrough = new Set(['--include', '--show-headers', '--globoff', '--silent', '--show-error', '--verbose'])
const formType = 'application/x-www-form-urlencoded'

export function parseCurl(source) {
  if (source.length > 256 * 1024 || new TextEncoder().encode(source).length > 256 * 1024) throw new Error('命令超过 256 KiB，请缩短后再导入。')
  const args = words(source)
  if (!/^curl(?:\.exe)?$/.test(args[0])) throw new Error('请粘贴以 curl 开头的 Bash 命令。')
  const spec = request('导入的请求')
  spec.headers = []
  const warnings = new Set()
  const body = []
  let json = false
  let head = false
  let method
  let auth = false
  let contentType = ''
  function setUrl(url) {
    if (spec.url) throw new Error('仅支持单个请求地址。')
    if (url.length > 8192 || /[\s\\]/.test(url) || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error('需要完整的 HTTP(S) 地址，不支持本地文件、空格或超长地址。')
    }
    const target = new URL(url)
    if (target.username || target.password) throw new Error('请移除地址中的用户名或密码，改用认证面板。')
    spec.url = url
    spec.params = [...target.searchParams].map(([key, value]) => field(key, value))
    if (spec.params.length > 300) throw new Error('查询参数过多，请精简至 300 项以内。')
  }
  function header(key, value) {
    const name = key.toLowerCase()
    if (!/^[!#$%&'*+.^_\x60|~\w-]+$/.test(key) || /[^\t\x20-\x7e\x80-\xff]/.test(value)) {
      throw new Error('请求头格式无效，请检查名称、换行和非 ASCII 字符。')
    }
    if (managed.test(name)) {
      warnings.add('已忽略 Host、Content-Length 等由客户端管理的头。')
      return
    }
    if (!value) throw new Error('暂不支持空请求头或移除默认请求头。')
    if (name === 'content-type') {
      if (contentType) throw new Error('存在多个 Content-Type，请保留其中一个。')
      contentType = value.split(';')[0].trim().toLowerCase()
      if (contentType.startsWith('multipart/')) throw new Error('暂不支持 multipart 表单，请改用 URL 编码表单。')
    }
    if (name === 'authorization') {
      if (auth) throw new Error('存在多组认证信息，请只保留一组。')
      auth = true
      if (/^bearer\s+\S+$/i.test(value)) {
        spec.auth = 'Bearer Token'
        spec.token = value.replace(/^bearer\s+/i, '')
        return
      }
    }
    spec.headers.push(field(key, value))
    if (spec.headers.length > 80) throw new Error('请求头最多 80 个。')
  }

  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('-')) { setUrl(arg); continue }
    if (passthrough.has(arg) || /^-[isSvg]+$/.test(arg)) continue
    if (arg === '--head' || arg === '-I') { head = true; continue }
    if (arg === '--location' || arg === '-L') { warnings.add('已忽略 -L，工作台不会自动跟随重定向。'); continue }
    if (arg === '--compressed') { warnings.add('响应由本机客户端自动解压。'); continue }
    if (arg === '--insecure' || arg === '-k') throw new Error('不支持关闭 TLS 证书校验，请移除 -k 或 --insecure。')
    if (/^-(?:[FKToO]|-(?:config|form|upload-file|output|cookie-jar|cert|key)\b)/.test(arg)) throw new Error(files)
    const eq = arg.indexOf('=')
    const short = options.get(arg.slice(0, 2))
    const option = short || (eq === -1 ? arg : arg.slice(0, eq))
    const read = () => {
      const value = short && arg.length > 2 ? arg.slice(2) : !short && eq !== -1 ? arg.slice(eq + 1) : args[++i]
      if (value === undefined) throw new Error(option + ' 缺少参数。')
      return value
    }
    switch (option) {
      case '--url': setUrl(read()); break
      case '--request':
        if (method) throw new Error('只能指定一个请求方法。')
        method = read().toUpperCase()
        if (!methods.includes(method)) throw new Error('不支持该 HTTP 方法。')
        break
      case '--header': {
        const value = read()
        if (value.startsWith('@')) throw new Error(files)
        const split = value.indexOf(':')
        if (split < 1) throw new Error('请求头应为“名称: 值”。')
        header(value.slice(0, split).trim(), value.slice(split + 1).trim())
        break
      }
      case '--user-agent': header('User-Agent', read()); break
      case '--referer': header('Referer', read()); break
      case '--cookie': {
        const value = read()
        if (!value.includes('=') || value.startsWith('@')) throw new Error(files)
        header('Cookie', value)
        break
      }
      case '--user': {
        if (auth) throw new Error('存在多组认证信息，请只保留一组。')
        const value = read()
        const split = value.indexOf(':')
        if (split < 1) throw new Error('请提供 user:password 或稍后在认证面板输入。')
        auth = true
        spec.auth = 'Basic Auth'
        spec.user = value.slice(0, split)
        spec.password = value.slice(split + 1)
        break
      }
      case '--max-time':
        spec.timeout = Number(read())
        if (!Number.isInteger(spec.timeout) || spec.timeout < 1 || spec.timeout > 60) throw new Error('超时只支持 1 至 60 的整数秒。')
        break
      case '--data':
      case '--data-raw':
      case '--data-binary':
      case '--data-urlencode':
      case '--json': {
        const value = read()
        if (option !== '--data-raw' && value.startsWith('@')) throw new Error(files)
        if (json || (option === '--json' && body.length)) throw new Error('--json 不能与其他正文选项混用。')
        if (option === '--data-urlencode') {
          const index = value.indexOf('=')
          if (index < 0 || value.slice(0, index).includes('@')) throw new Error('--data-urlencode 仅支持 name=value，不支持文件。')
          body.push(value.slice(0, index + 1) + encodeURIComponent(value.slice(index + 1)))
        } else {
          json = option === '--json'
          body.push(value)
        }
        break
      }
      default: {
        const flag = option.match(/^--?[\w-]+/)?.[0]?.slice(0, 32) || ''
        throw new Error('暂不支持选项 ' + flag + '，请移除后再导入。')
      }
    }
  }
  if (!spec.url) throw new Error('请提供一个 HTTP(S) 地址。')
  if (head && method && method !== 'HEAD') throw new Error('--head 与请求方法冲突。')
  spec.method = method || (head ? 'HEAD' : body.length ? 'POST' : 'GET')
  if (body.length) {
    if (['GET', 'HEAD'].includes(spec.method)) throw new Error('GET 和 HEAD 不支持携带正文。')
    if (json && !spec.headers.some(h => h.key.toLowerCase() === 'accept')) header('Accept', 'application/json')
    const mime = contentType || (json ? 'application/json' : formType)
    const raw = body.join('&')
    spec.body = raw
    spec.bodyType = '文本'
    if (mime === 'application/json' || mime.endsWith('+json')) {
      spec.bodyType = 'JSON'
    } else if (mime === formType) {
      const fields = new URLSearchParams(raw)
      if (fields.size > 300) throw new Error('表单字段过多，请精简至 300 项以内。')
      if (fields.toString() === raw.replace(/%20/gi, '+') && !fields.has('')) {
        spec.form = [...fields].map(([key, value]) => field(key, value))
        spec.body = ''
        spec.bodyType = '表单'
        if (raw.includes('%20')) warnings.add('表单中的空格将使用 + 编码。')
      } else {
        warnings.add('为保留原始编码，此请求体作为文本导入。')
        if (!contentType) header('Content-Type', formType)
      }
    }
  }
  if (/{{[\w.-]+}}/.test(JSON.stringify(spec))) throw new Error('导入时不解析环境变量，请移除占位符并在新标签页中手动添加。')
  if (auth || spec.headers.some(h => /cookie|token|secret|key/i.test(h.key))) {
    warnings.add('检测到凭证。导入后请核对目标和认证信息。')
  }
  const payload = compile(spec, [])
  return { spec, origin: new URL(spec.url).origin, count: payload.headers.length, warnings: [...warnings] }
}
