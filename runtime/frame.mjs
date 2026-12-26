import { createServer } from 'node:http'
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'

const mime = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/manifest+json' }
const limit = 4 * 1024 * 1024
const problem = (status, message) => Object.assign(new Error(message), { status })

async function readJSON(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw problem(415, '请求必须使用 JSON。')
  }
  if (Number(req.headers['content-length']) > limit) throw problem(413, '请求超过 4 MiB。')
  let bytes = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > limit) throw problem(413, '请求超过 4 MiB。')
    chunks.push(chunk)
  }
  try {
    const obj = JSON.parse(Buffer.concat(chunks).toString())
    if (!obj || Array.isArray(obj) || typeof obj !== 'object') throw new Error()
    return obj
  } catch {
    throw problem(400, '请求需要有效的 JSON 对象。')
  }
}

// Each browser needs both the HttpOnly session cookie and the header from its page.
// Cookies alone are shared between ports on the same host.
function sessions(port) {
  const key = randomBytes(32)
  const name = 'desk_' + port
  const sign = value => createHmac('sha256', key).update(value).digest('hex')
  const match = (value, expected) => /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
  function read(req) {
    const cookie = req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name + '='))
    const [id, mac] = cookie?.slice(name.length + 1).split('.') || []
    return /^[a-f0-9]{32}$/.test(id) && match(mac, sign(id)) ? id : null
  }
  return {
    issue(req, res) {
      const id = read(req) || randomBytes(16).toString('hex')
      res.setHeader('Set-Cookie', name + '=' + id + '.' + sign(id) + '; Path=/; HttpOnly; SameSite=Strict')
      return sign('page/' + id)
    },
    check(req) {
      const id = read(req)
      const proof = req.headers['x-desk-token']
      if (!id || !match(proof, sign('page/' + id))) throw problem(403, '本地会话已失效，请在底栏点击「重新验证」。')
      return id
    }
  }
}

function reply(res, status, body) {
  if (res.writableEnded || res.destroyed) return
  const data = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(data)
}

export async function startFrame({ app, tool, parent, dist, port = 0 }) {
  const host = '127.0.0.1'
  const connections = new Set()
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 })
  // Standalone tool previews can already own a classroom port. Only serve
  // origins bound by this process, never an unrelated local listener.
  const candidates = port ? [port, ...(port <= 49535 ? [port + 16000] : []), 0] : [0]
  for (const candidate of candidates) {
    try {
      server.listen(candidate, host)
      await once(server, 'listening')
      break
    } catch (error) {
      if (!candidate || !['EADDRINUSE','EACCES'].includes(error.code)) throw error
    }
  }
  if (port && server.address().port !== port) {
    console.warn(app+' 的首选端口 '+port+' 不可用，已切换至 '+server.address().port+'。工具内的本地存档按端口隔离，请及时导出。')
  }
  const local = host + ':' + server.address().port
  const origin = 'http://' + local
  const auth = sessions(server.address().port)

  function address(req) {
    if (req.headers.host !== local || !/^\/(?!\/)/.test(req.url) || req.url.includes('\\')) {
      throw problem(403, '请使用启动时显示的本机地址。')
    }
    if (req.headers.origin && req.headers.origin !== origin) throw problem(403, '拒绝跨站访问。')
    return new URL(req.url, origin).pathname
  }

  async function route(req, res) {
    const path = address(req)
    if (path.startsWith('/api/')) {
      if (req.method !== 'POST') throw problem(405, '接口仅接受 POST。')
      if (req.headers.origin !== origin) throw problem(403, '拒绝外部请求。')
      const session = auth.check(req)
      const body = await readJSON(req)
      // Probes must never query a database or touch an external target.
      if (path === '/api/desk/status') return reply(res, 200, { app })
      const controller = new AbortController()
      res.on('close', () => { if (!res.writableFinished) controller.abort() })
      const result = await tool.handle?.({ path, body, signal: controller.signal, req, origin, session })
      if (result === undefined) throw problem(404, '不存在此接口。')
      return reply(res, 200, result)
    }
    if (path === '/classroom.js') {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      return res.end(await readFile(new URL('./bridge.js', import.meta.url)))
    }
    if (tool.demo && path.startsWith('/demo/')) return tool.demo({ path, req, res, origin })
    if (req.method !== 'GET' && req.method !== 'HEAD') throw problem(405, '不支持此操作。')
    if (path === '/' || path === '/index.html') {
      const page = await readFile(new URL('index.html', dist), 'utf8')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.end(page.replace('</head>', '<meta name="classroom-parent" content="'+parent+'"><script type="module" src="/classroom.js"></script></head>').replace('__DESK_TOKEN__', auth.issue(req, res)).replace('__SUITE__', 'off'))
    }
    const ext = path.split('.').pop()
    if (['/mark.svg', '/app.webmanifest', '/icon-192.png', '/icon-512.png'].includes(path) || (/^\/assets\/[\w.-]+$/.test(path) && Object.hasOwn(mime, ext))) {
      const asset = await readFile(new URL(path.slice(1), dist)).catch(error => {
        // The student archive stores identical content-hashed fonts only once.
        if (error.code!=='ENOENT' || ext!=='woff2') throw error
        return readFile(new URL('../dist'+path, import.meta.url))
      })
      if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
      res.setHeader('Content-Type', mime[ext])
      return res.end(asset)
    }
    throw problem(404, '页面不存在。')
  }

  server.on('connection', socket => {
    connections.add(socket)
    socket.on('close', () => connections.delete(socket))
  })
  server.on('request', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors " + parent,
      "form-action 'none'", "font-src 'self' data:", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'",
      "connect-src 'self'", "worker-src 'self' blob:"
    ].join('; '))
    route(req, res).catch(error => {
      if (res.headersSent) return res.destroy()
      if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600) {
        return reply(res, error.status, { error: error.message })
      }
      if (error.code === 'ENOENT') return reply(res, 404, { error: '资源不存在，请先运行 npm run build。' })
      reply(res, 500, { error: '本地服务处理失败。' })
    })
  })
  return {
    origin,
    async close() {
      server.close()
      for (const socket of connections) socket.destroy()
      await tool.dispose?.()
    }
  }
}
