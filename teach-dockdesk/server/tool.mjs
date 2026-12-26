import { spawn } from 'node:child_process'
import { inspect } from './diagnostic.mjs'

const fail = (status, message) => Object.assign(new Error(message), { status })
const host = process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'
const containerId = /^[0-9a-f]{64}$/
const bytesLimit = 2 * 1024 * 1024
const transitions = {
  start: ['exited', 'created'],
  stop: ['running', 'restarting'],
  restart: ['running', 'restarting']
}

// docker logs demultiplexes container output into two different pipes.
// Decode each stream separately, then order timestamped lines in UTC.
export function joinLogs(stdout, stderr) {
  if (!stderr) return stdout
  if (!stdout) return stderr
  return [...stdout.split(/\r?\n/), ...stderr.split(/\r?\n/)]
    .filter(Boolean)
    .map(line => ({ line, timestamp: /^([0-9T:.\-]+Z) /.exec(line)?.[1] || '' }))
    .sort((a,b) => a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0)
    .map(record => record.line)
    .join('\n')
}

function cli(args, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    // Do not inherit Docker context, endpoint, headers or TLS overrides.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^docker_/i.test(key)))
    const child = spawn('docker', ['--host', host, ...args], {
      env, shell: false, windowsHide: true, signal, killSignal:'SIGKILL', stdio: ['ignore', 'pipe', 'pipe']
    })
    const logs = args[0] === 'logs'
    const output = []
    const errors = []
    let size = 0
    const timeout = setTimeout(() => {
      child.kill('SIGKILL')
      reject(fail(504, 'Docker 操作超时。请刷新核对实际状态。'))
    }, args[0] === 'container' ? 25000 : 12000)
    function collect(chunk, target) {
      size += chunk.length
      if (size > bytesLimit) {
        child.kill('SIGKILL')
        reject(fail(413, 'Docker 输出超过 2 MiB，请缩小日志范围或在终端核对。'))
      } else if (target) target.push(chunk)
    }
    child.stdout.on('data', data => collect(data, output))
    child.stderr.on('data', data => collect(data, logs && errors))
    child.on('error', error => {
      clearTimeout(timeout)
      reject(fail(503, error.code === 'ENOENT'
        ? '未找到 Docker CLI。请先安装并确认 docker 在 PATH 中。'
        : '无法运行 Docker CLI。请检查本机权限。'))
    })
    child.on('close', code => {
      clearTimeout(timeout)
      if (code === 0) {
        const text = Buffer.concat(output).toString('utf8')
        return resolve(logs ? joinLogs(text, Buffer.concat(errors).toString('utf8')) : text)
      }
      reject(fail(502, logs ? '无法读取容器日志。请核对日志驱动和容器状态。'
        : args[0] === 'inspect' ? '读取容器诊断失败，请核对权限和容器是否仍存在。'
        : args[0] === 'stats' ? '无法读取资源快照。请刷新容器列表并确认容器仍在运行。'
        : args[0] === 'container' ? '操作未完成，请刷新核对实际状态。'
        : '无法连接本机 Docker。请检查 Docker 是否运行，以及当前用户是否有权访问 ' + host + '。'))
    })
  })
}

// Project and service labels are sufficient. Never request command lines,
// environment variables, mount paths, or full container inspection data.
const containers = {
  id: '.ID', name: '.Names', state: '.State', status: '.Status',
  image: '.Image', ports: '.Ports', project: '.Label "com.docker.compose.project"',
  service: '.Label "com.docker.compose.service"'
}
const images = {
  id: '.ID', repository: '.Repository', tag: '.Tag', size: '.Size', age: '.CreatedSince'
}
const stats = {
  id: '.ID', cpu: '.CPUPerc', memory: '.MemUsage', percent: '.MemPerc',
  network: '.NetIO', disk: '.BlockIO', pids: '.PIDs'
}
const volume = { name: '.Name', driver: '.Driver', scope: '.Scope', project: '.Label "com.docker.compose.project"' }
const network = { id: '.ID', ...volume }
function format(spec) {
  return Object.values(spec).map(field => '{{json (' + field + ')}}').join('\t')
}
function parse(output, spec) {
  const keys = Object.keys(spec)
  try {
    return output.split(/\r?\n/).filter(Boolean).map(line => {
      const fields = line.split('\t').map(value => JSON.parse(value))
      if (fields.length !== keys.length || fields.some(v => typeof v !== 'string')) throw Error()
      const row = Object.fromEntries(keys.map((key, i) => [key, fields[i]]))
      if (spec === containers && !containerId.test(row.id)) throw Error()
      return row
    })
  } catch {
    throw fail(502, 'Docker CLI 返回格式异常，请核对版本。')
  }
}

export function dockerHandler(run = cli, control = false) {
  const changing = new Set()
  const list = async (signal, id) => parse(await run([
    'ps', '--all', '--no-trunc', '--format', format(containers),
    ...(id ? ['--filter', 'id=' + id] : [])
  ], signal), containers)

  async function dispatch({ path, body, signal }) {
    if (path === '/api/docker/networks') {
      const items = parse(await run(['network', 'ls', '--no-trunc', '--format', format(network)], signal), network)
      return { items }
    }
    if (path === '/api/docker/volumes') {
      const items = parse(await run(['volume', 'ls', '--format', format(volume)], signal), volume)
      return { items }
    }
    if (path === '/api/docker/list') {
      const rows = await list(signal)
      const refs = parse(await run(['image', 'ls', '--no-trunc', '--format', format(images)], signal), images)
      return { containers: rows, images: refs, control, host }
    }
    if (!['/api/docker/logs','/api/docker/control','/api/docker/stats','/api/docker/diagnostic'].includes(path)) return
    const { id, action, name, state, tail } = body
    if (typeof id !== 'string' || !containerId.test(id)) throw fail(400, '请使用完整的容器 ID。')
    if (path === '/api/docker/diagnostic') return inspect(run,id,signal)
    if (path === '/api/docker/stats') {
      const rows = parse(await run(['stats', '--no-stream', '--no-trunc', '--format', format(stats), id], signal), stats)
      if (rows.length !== 1 || rows[0].id !== id || rows[0].cpu === '--') {
        throw fail(409, '未收到该容器的有效快照，请刷新列表核对运行状态。')
      }
      return rows[0]
    }
    if (path === '/api/docker/logs') {
      if (![50, 200, 500].includes(tail)) throw fail(400, '不支持此日志行数。')
      const text = await run(['logs', '--timestamps', '--tail', String(tail), id], signal)
      return { text }
    }
    if (!control) throw fail(409, '当前服务只允许查看。')
    if (typeof action !== 'string' || !Object.hasOwn(transitions, action) || body.confirm !== true) {
      throw fail(400, '请确认要执行的容器操作。')
    }
    if (changing.has(id)) throw fail(409, '此容器有正在执行的操作。')
    changing.add(id)
    try {
      const [row] = await list(signal, id)
      if (!row || row.id !== id || row.name !== name || row.state !== state || !transitions[action].includes(row.state)) {
        throw fail(409, '容器或运行状态已变化，请刷新后重试。')
      }
      await run(['container', action, id], signal)
      return { ok: true }
    } finally {
      changing.delete(id)
    }
  }

  // Each request runs at most one CLI process at a time. Bound the combined
  // work of simultaneous tabs, including repeated log and stats refreshes.
  let active = 0
  return async function handle(context) {
    context.signal?.throwIfAborted()
    if (active >= 4) throw fail(429, '已有 4 个 Docker 请求在运行，请稍后重试。')
    active++
    try {
      return await dispatch(context)
    } finally {
      active--
    }
  }
}

export const handle = dockerHandler(cli, process.env.DOCKDESK_ALLOW_CONTROL === '1')
