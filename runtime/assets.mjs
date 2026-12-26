// Only called after origin and route validation. HTML, mutable files, session
// data and failed responses never enter the cache.
import { readFile } from 'node:fs/promises'

function preferences(header = '') {
  const q = { br: 0, gzip: 0 }
  for (const part of header.split(',')) {
    const match = /^\s*(br|gzip)\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(part)
    if (match) q[match[1].toLowerCase()] = Number(match[2] ?? 1)
  }
  return (q.gzip > q.br ? ['gzip', 'br'] : ['br', 'gzip']).filter((codec) => q[codec] > 0)
}

// One bounded LRU per launcher, shared by the hub and all embedded tools.
// Concurrent tabs share reads. Slow or failed reads never displace good data.
export function createFileServer({ read = readFile, capacity = 4 * 1024 * 1024 } = {}) {
  const cache = new Map()
  const pending = new Map()
  // At most two missing sidecars per resident immutable asset. Drop the
  // hints on eviction so a replacement build will be checked again.
  const absent = new Set()
  let size = 0

  function load(url, shared) {
    const key = url.href
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit
    }
    if (pending.has(key)) return pending.get(key)
    const task = read(url)
      .catch((error) => {
        if (error.code !== 'ENOENT' || !shared) throw error
        return read(shared)
      })
      .then((bytes) => {
        absent.delete(key) // A concurrent read can succeed after another request fell back.
        if (bytes.length > 0 && bytes.length <= capacity) {
          while (size + bytes.length > capacity || cache.size >= 128) {
            const oldest = cache.keys().next().value
            size -= cache.get(oldest).length
            cache.delete(oldest)
            const original = oldest.replace(/\.(br|gz)$/, '')
            absent.delete(original + '.br')
            absent.delete(original + '.gz')
          }
          cache.set(key, bytes)
          size += bytes.length
        }
        return bytes
      })
      .finally(() => pending.delete(key))
    pending.set(key, task)
    return task
  }

  return async function serveFile(req, res, url, mime, sharedFont) {
    const hashed = /\/assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2|svg|png|webp)$/.exec(url.pathname)
    let bytes, missing
    let selected = url.href
    if (hashed && (hashed[1] === 'js' || hashed[1] === 'css')) {
      res.setHeader('Vary', 'Accept-Encoding')
      for (const codec of preferences(req.headers['accept-encoding'])) {
        const key = url.href + (codec === 'br' ? '.br' : '.gz')
        if (absent.has(key)) continue
        try {
          bytes = await load(new URL(key))
          selected = key
          res.setHeader('Content-Encoding', codec)
          break
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
          missing ??= []
          missing.push(key)
        }
      }
    }
    if (!bytes) bytes = hashed ? await load(url, sharedFont) : await read(url)
    if (missing && cache.has(selected)) {
      for (const key of missing) if (!cache.has(key)) absent.add(key)
    }
    if (hashed) res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
    res.setHeader('Content-Type', mime)
    res.setHeader('Content-Length', bytes.length)
    res.end(req.method === 'HEAD' ? undefined : bytes)
  }
}
