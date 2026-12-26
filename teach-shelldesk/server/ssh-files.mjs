import { downloadLimit, previewLimit, entryLimit, timeout, validName, validPath, previewText } from '../src/ssh-files.js'

class FileError extends Error {}
const type = attrs => attrs.isDirectory() ? 'dir' : attrs.isFile() ? 'file' : attrs.isSymbolicLink() ? 'link' : 'special'
const size = attrs => Number.isSafeInteger(attrs.size) && attrs.size >= 0 ? attrs.size : null

// A live SFTP handle needs a CLOSE even after a failed FSTAT, READ or
// READDIR. A failed cleanup must not mask the original protocol status.
// Cancellation instead tears down the entire channel.
async function withHandle(call, handle, operation) {
  let result
  try {
    result = await operation(handle)
  } catch (error) {
    await call('close', handle).catch(() => {})
    throw error
  }
  await call('close', handle)
  return result
}

async function list(call, requested) {
  const path = await call('realpath', requested)
  if (!validPath(path)) throw new FileError('无法显示此目录路径。')
  return withHandle(call, await call('opendir', path), handle => readDirectory(call, path, handle))
}

async function readDirectory(call, path, handle) {
  const entries = []
  const names = new Set()
  let skipped = 0
  let truncated = true
  // Reading a path with readdir(path) would buffer the whole directory.
  // Limit both returned entries and round trips, including untrusted names.
  outer: for (let n = 0; n <= entryLimit; n++) {
    let batch
    try { batch = await call('readdir', handle) }
    catch (error) {
      if (error.code !== 1) throw error // SSH_FX_EOF
      truncated = false
      break
    }
    for (const { filename: name, attrs } of batch) {
      if (entries.length + skipped >= entryLimit) break outer
      if (!validName(name) || Buffer.byteLength(name) > 255 || names.has(name)) { skipped++; continue }
      names.add(name)
      entries.push({ name, kind: type(attrs), size: size(attrs), modified: attrs.mtime ?? null })
    }
  }
  return { path, entries, skipped, truncated }
}

async function read(call, path, download) {
  function check(attrs) {
    if (!attrs.isFile()) throw new FileError('只支持读取普通文件。')
    if (download && (size(attrs) ?? Infinity) > downloadLimit) {
      throw new FileError('仅支持下载已知大小且不超过 2 MiB 的文件。')
    }
  }
  check(await call('lstat', path))
  return withHandle(call, await call('open', path, 'r'), async handle => {
    const attrs = await call('fstat', handle)
    check(attrs)
    return readFile(call, handle, attrs, download)
  })
}

async function readFile(call, handle, attrs, download) {
  const limit = download ? downloadLimit : previewLimit
  // Check actual bytes as well as metadata. An extra byte detects growth,
  // including a file whose declared size was smaller than its real content.
  const bytes = Buffer.alloc(limit + 1)
  let offset = 0
  while (offset < bytes.length) {
    const n = await call('read', handle, bytes, offset, Math.min(32768, bytes.length - offset), offset)
    if (!n) break
    offset += n
  }
  if (download) {
    if (offset !== attrs.size) throw new FileError('文件大小发生变化，请刷新后重试。')
    return { data: bytes.toString('base64', 0, offset) }
  }
  const truncated = offset > limit
  return { text: previewText(bytes.subarray(0, Math.min(limit, offset)), truncated), truncated, size: size(attrs) }
}

function explain(error) {
  if (error instanceof FileError) return error.message
  if (error.code === 2) return '文件或目录已不存在，请刷新列表。'
  if (error.code === 3) return '当前账号没有读取权限。'
  return '读取失败，请检查 SFTP 服务和访问权限。'
}

// A short-lived SFTP channel shares the verified SSH transport with the PTY.
// Closing this channel cancels outstanding reads without ending the terminal.
export function fileService(client, send, deadline = timeout) {
  let task, opening = 0
  function stop() {
    if (!task) return
    const current = task
    task = null
    clearTimeout(current.timer)
    current.channel?.end()
  }
  function request({ id, action, path }, congested = false) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id)) return
    if (action === 'cancel') {
      if (task?.id === id) stop()
      return
    }
    const reply = result => send({ type: 'files', id, ...result })
    if (!['list', 'preview', 'download'].includes(action) ||
        !(validPath(path) || (action === 'list' && path === '.'))) {
      return reply({ error: '文件请求或路径无效。' })
    }
    if (congested) return reply({ error: '终端输出繁忙，请稍后重试。' })
    if (task) return reply({ error: 'SFTP 通道忙，请稍后重试。' })
    // ssh2 exposes no channel before its callback. Leave room for one retry
    // after an interrupted handshake, and close late arrivals immediately.
    if (opening >= 2) return reply({ error: 'SFTP 未响应。请稍后重试或重新连接。' })
    const current = task = { id }
    function finish(result) {
      if (current !== task) return
      stop()
      reply(result)
    }
    current.timer = setTimeout(() => finish({ error: '读取超时，请重试。' }), deadline).unref()
    opening++
    try {
      client.sftp((error, channel) => {
        opening--
        if (error) return finish({ error: '无法打开 SFTP，请检查服务器是否启用了此服务。' })
        channel.on('error', () => finish({ error: 'SFTP 通道异常，请重试。' }))
        channel.once('close', () => finish({ error: 'SFTP 通道已关闭，请重试。' }))
        if (current !== task) return channel.end()
        current.channel = channel
        const call = (method, ...args) => new Promise((resolve, reject) => {
          if (current !== task) return reject(new Error())
          channel[method](...args, (err, value) => err ? reject(err) : resolve(value))
        })
        const operation = action === 'list' ? list(call, path) : read(call, path, action === 'download')
        operation.then(finish, err => finish({ error: explain(err) }))
      })
    } catch {
      opening--
      finish({ error: '无法打开 SFTP 通道。' })
    }
  }
  return { request, stop }
}
