// Only ever called after the route has validated the path and the origin.
// Never cache HTML, session data or an error response under an asset URL.
import { readFile } from 'node:fs/promises'

function acceptsGzip(value = '') {
  for (const part of value.split(',')) {
    const [name, ...params] = part.trim().split(';')
    if (name.trim().toLowerCase() !== 'gzip') continue
    if (!params.length) return true
    const quality = /^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i.exec(params.join(';'))
    return !!quality && Number(quality[1]) > 0
  }
  return false
}

export async function serveFile(req, res, url, mime, sharedFont) {
  const hashed = /\/assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2|svg|png|webp)$/.exec(url.pathname)
  let bytes
  if (hashed && (hashed[1] === 'js' || hashed[1] === 'css')) {
    res.setHeader('Vary', 'Accept-Encoding')
    if (acceptsGzip(req.headers['accept-encoding'])) {
      try {
        bytes = await readFile(new URL(url.href + '.gz'))
        res.setHeader('Content-Encoding', 'gzip')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
  }
  if (!bytes) {
    try {
      bytes = await readFile(url)
    } catch (error) {
      if (error.code !== 'ENOENT' || !sharedFont) throw error
      bytes = await readFile(sharedFont)
    }
  }
  if (hashed) res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
  res.setHeader('Content-Type', mime)
  res.setHeader('Content-Length', bytes.length)
  res.end(req.method === 'HEAD' ? undefined : bytes)
}
