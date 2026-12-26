import { fork } from 'node:child_process'
import { randomUUID, X509Certificate } from 'node:crypto'
import { isAbsolute } from 'node:path'

const maxWorkers = 4
const idleMs = 15 * 60 * 1000

function fault(message, status = 400) {
  return Object.assign(new Error(message), { status })
}

// A conservative first pass for the editor. The database must also enforce
// read-only access, especially for user-defined functions and stored routines.
export function readStatement(input) {
  if (typeof input !== 'string' || !input.trim() || input.length > 32000 || input.includes('\0')) {
    throw fault('请输入一条查询语句，最长 32,000 个字符。')
  }
  // Mask quoted text before checking verbs. Refuse executable MySQL comments
  // and ambiguous escapes instead of guessing at the connection's SQL mode.
  const stripped = input.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|--[^\r\n]*|\/\*[\s\S]*?\*\//g, part => {
    if (/^--\S/.test(part) || part.includes('\\') || /^\/\*(?:M?!|\+)/i.test(part) || part.slice(2).includes('/*')) {
      throw fault('请在 -- 后留空格。暂不支持转义符、嵌套注释或可执行注释。')
    }
    return ' '.repeat(part.length)
  })
  // REPLACE(text, from, to) is a string function. Check the original gap so
  // a quoted table name masked above cannot be mistaken for whitespace.
  const verbs = stripped.replace(/\breplace(?=\s*\()/gi, (word, offset) =>
    /^replace\s*\(/i.test(input.slice(offset)) ? ' '.repeat(word.length) : word)
  if (!/^\s*(select|with)\b/i.test(stripped) || /['"`]|\/\*|;(?=\s*\S)/.test(stripped) ||
      /\b(insert|update|delete|merge|replace|create|alter|drop|truncate|grant|revoke|copy|into|exec|execute|call|set|lock|unlock|attach|detach|vacuum|pragma|load_extension|load_file|readfile|writefile|dblink\w*|pg_\w+|lo_\w+|set_config|nextval|setval|sleep|benchmark|get_lock|release_lock|sys_exec|sys_eval)\b|:=/i.test(verbs)) {
    throw fault('只允许一条只读 SELECT 或 WITH 查询，不能包含写入、锁或管理命令。')
  }
  const end = stripped.indexOf(';')
  return (end < 0 ? input : input.slice(0, end)).trim()
}

// Keep all options server-controlled. The editor sends the same single
// SELECT/WITH as a normal query, never a user-supplied EXPLAIN statement.
export function planStatement(engine,input) {
  const sql=readStatement(input)
  if (engine==='postgres') return 'EXPLAIN (FORMAT JSON) '+sql
  if (engine==='mysql') return 'EXPLAIN FORMAT=JSON '+sql
  if (engine==='sqlite' || engine==='demo') return 'EXPLAIN QUERY PLAN '+sql
  throw fault('不支持此数据库的执行计划。')
}

function readCA(value) {
  if (value === undefined || value === '') return
  if (typeof value !== 'string' || Buffer.byteLength(value)>65536) throw fault('CA 证书不能超过 64 KiB。')
  const pattern = /-----BEGIN CERTIFICATE-----[\sA-Za-z0-9+/=]+-----END CERTIFICATE-----/g
  const certs = value.match(pattern)
  try {
    if (certs && !value.replace(pattern,'').trim() && certs.every(cert => new X509Certificate(cert).ca)) {
      return certs.join('\n')
    }
  } catch { /* Return only a validation message, never the raw input. */ }
  throw fault('请仅填写 PEM 格式的 CA 证书，不能包含私钥。')
}

function configFor(body) {
  const { engine, path, host, port, user, password, database, tls } = body
  if (engine === 'demo') return { engine }
  if (engine === 'sqlite') {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw fault('请填写本机数据库文件的绝对路径。')
    return { engine, path }
  }
  if (!['postgres', 'mysql'].includes(engine)) throw fault('不支持的数据库类型。')
  if (typeof host !== 'string' || !/^[A-Za-z0-9._:-]{1,253}$/.test(host) ||
      !Number.isInteger(port) || port < 1 || port > 65535) throw fault('主机名或端口无效。')
  if ([user,database].some(x => typeof x !== 'string' || !x.trim() || x.length > 128 || x.includes('\0')) ||
      typeof password !== 'string' || !password || password.length > 4096) {
    throw fault('请填写数据库名、只读账户和密码。')
  }
  const ca = tls !== false ? readCA(body.ca) : undefined
  return { engine, host, port, user, database, password, tls: tls !== false, ca }
}

// Each running workbench owns its connection limit, jobs and expiry timer.
// Closing one instance must never cancel queries belonging to another.
export function createDataTool() {
  const connections = new Map()
  const jobs = new Map()
  const idle = new Map()
  let sweep

  function disconnect(id, item) {
    connections.delete(id)
    if (!connections.size) {
      clearInterval(sweep)
      sweep = undefined
    }
    idle.get(item)?.close()
    for (const task of jobs.values()) {
      if (task.item === item) task.abort()
    }
  }

  function expire() {
    for (const [id, item] of connections) {
      if (Date.now() - item.seen >= idleMs) disconnect(id, item)
    }
  }

  function dispose() {
    clearInterval(sweep)
    sweep = undefined
    connections.clear()
    for (const task of jobs.values()) task.abort()
    for (const worker of idle.values()) worker.close()
  }

  // Only the synthetic, read-only database can stay warm. Key by the private
  // connection object, never by engine name or an ID supplied by the browser.
  function acquire(item) {
    const cached = idle.get(item)
    if (cached) {
      if (cached.job.connected && !cached.job.killed) {
        cached.detach()
        cached.job.ref()
        cached.job.channel.ref()
        return cached.job
      }
      cached.close()
    }
    if (jobs.size + idle.size >= maxWorkers) idle.values().next().value.close()
    return fork(new URL('./db-worker.mjs', import.meta.url), [], {
      execArgv: ['--max-old-space-size=128'], env: { NODE_NO_WARNINGS: '1' },
      stdio: ['ignore','ignore','ignore','ipc'],
    })
  }

  function park(item, job) {
    // Concurrent reads of the same connection may finish in either order.
    // Retain just one idle worker and let the application exit without waiting.
    if (idle.has(item) || !job.connected) return job.kill('SIGKILL')
    const timer = setTimeout(close, 30000).unref()
    function detach() {
      clearTimeout(timer)
      idle.delete(item)
      job.off('exit', detach)
      job.off('error', close)
    }
    function close() {
      detach()
      job.kill('SIGKILL')
    }
    idle.set(item, {job, detach, close})
    job.once('exit', detach)
    job.once('error', close)
    job.unref()
    job.channel.unref()
  }

  // Synchronous SQLite work remains interruptible by terminating its process.
  // Every job exclusively owns its worker until exactly one reply or cancellation.
  function run(item, sql, signal, plan=false) {
    if (signal?.aborted) throw fault('已取消。', 499)
    if (jobs.size >= maxWorkers) throw fault('已有 4 个任务运行中，请稍后再试。', 429)
    return new Promise((resolve, reject) => {
      const {config} = item
      const job = acquire(item)
      const abort = () => finish(fault('已取消。', 499))
      const reply = packet => finish(packet.error ? fault(packet.error) : null, packet.data)
      const exited = () => finish(fault('查询进程提前退出，请检查查询规模。', 502))
      const failed = () => finish(fault('无法启动查询进程。', 502))
      const timer = setTimeout(() => finish(fault('执行超时（12 秒），请缩小查询范围。', 504)), 12000)
      function finish(error, result) {
        // A late IPC send callback belongs to this task, never to a later one.
        if (jobs.get(job)?.abort !== abort) return
        jobs.delete(job)
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        job.off('message', reply)
        job.off('exit', exited)
        job.off('error', failed)
        if (!error && config.engine === 'demo') park(item, job)
        else job.kill('SIGKILL')
        if (error) reject(error)
        else resolve(result)
      }
      jobs.set(job, {item, abort})
      signal?.addEventListener('abort', abort, { once: true })
      job.once('message', reply)
      job.once('exit', exited)
      job.once('error', failed)
      try {
        job.send({ config, sql, plan }, error => { if (error) failed() })
      } catch {
        failed()
      }
    })
  }

  async function handle({path,body,signal,session}) {
    if (!['/api/connect','/api/schema','/api/query','/api/plan','/api/disconnect'].includes(path)) return
    if (!body || typeof body !== 'object' || !session) throw fault('无效的请求。')
    expire()
    const ticket = body.ticket ?? ''
    if (ticket !== '') {
      if (typeof ticket !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(ticket) ||
          body.id || (path !== '/api/connect' && path !== '/api/disconnect')) throw fault('无效的连接请求标识。')
      // The profile table also covers the time spent fetching the schema.
      // Only a matching session may cancel an in-flight request by ticket.
      for (const [id, item] of connections) {
        if (item.session !== session || item.ticket !== ticket) continue
        if (path === '/api/connect') throw fault('该连接请求已存在。', 409)
        disconnect(id, item)
        return { disconnected:true }
      }
      if (path === '/api/disconnect') throw fault('连接不存在或已取消。', 410)
    }
    if (path === '/api/connect') {
      if (connections.size >= 64) throw fault('连接过多，请先断开暂时不用的连接。', 429)
      const item = { config:configFor(body), session, ticket, seen:Date.now() }
      const id = randomUUID()
      connections.set(id, item)
      sweep ??= setInterval(expire, 30000).unref()
      try {
        return { id, schema:await run(item, null, signal) }
      } catch (error) {
        disconnect(id, item)
        throw error
      }
    }
    const item = connections.get(body.id)
    if (!item || item.session !== session) throw fault('连接不存在或已超过 15 分钟未使用，请重新连接。', 410)
    if (path === '/api/disconnect') {
      disconnect(body.id, item)
      return { disconnected:true }
    }
    item.seen = Date.now()
    if (path === '/api/schema') return { schema: await run(item, null, signal) }
    const plan=path==='/api/plan'
    const sql=plan ? planStatement(item.config.engine,body.sql) : readStatement(body.sql)
    return run(item,sql,signal,plan)
  }

  return { handle, dispose }
}

// Standalone tools use one pool per process.
export const { handle, dispose } = createDataTool()
