import assert from 'node:assert/strict'
import test from 'node:test'
import { createFileServer } from '../runtime/assets.mjs'

function fixture(read, capacity) {
  const serve = createFileServer({ read, capacity })
  return async (path, encoding = '') => {
    const headers = {}
    let body
    await serve(
      { method: 'GET', headers: { 'accept-encoding': encoding } },
      { setHeader: (key, value) => (headers[key] = value), end: (value) => (body = value.toString()) },
      new URL(path, 'file:///dist/'),
      'text/javascript',
    )
    return { headers, body }
  }
}

test('同一指纹并发读取只访问文件一次，原文、br、gzip 使用不同缓存项', async () => {
  let reads = 0
  const get = fixture(async (url) => {
    reads++
    return Buffer.from(url.pathname)
  })
  const url = '/assets/app-12345678.js'
  const results = await Promise.all(Array.from({ length: 64 }, () => get(url, 'gzip, br')))
  assert.equal(reads, 1)
  assert.ok(results.every((r) => r.body === url + '.br' && r.headers['Content-Encoding'] === 'br'))
  assert.equal((await get(url, 'br;q=0')).body, url)
  assert.equal((await get(url, 'br;q=0.2, gzip;q=0.5')).body, url + '.gz')
  assert.equal((await get(url, 'BR')).body, url + '.br')
  assert.equal(reads, 3)
})

test('错误可重试、无指纹资源不缓存、超出容量按访问顺序淘汰', async () => {
  let count = 0
  const get = fixture(async (url) => {
    count++
    if (count === 1) throw Object.assign(Error('temporary'), { code: 'EIO' })
    return Buffer.from(url.pathname.includes('large') ? 'oversize' : String(count))
  }, 2)
  const request = async (id) => (await get('/assets/' + id + '-ABCDef12.js')).body
  await assert.rejects(request('a'), /temporary/)
  assert.equal(await request('a'), '2')
  assert.equal(await request('b'), '3')
  assert.equal(await request('a'), '2')
  assert.equal(await request('large'), 'oversize')
  assert.equal(await request('c'), '5')
  assert.equal(await request('a'), '2')
  assert.equal(await request('b'), '6')
  assert.notEqual((await get('/index.html')).body, (await get('/index.html')).body)
})

test('缺失的压缩副本仅在成功缓存原文或备选编码后跳过，淘汰后重新检查', async () => {
  const reads = []
  const get = fixture(async ({ pathname }) => {
    reads.push(pathname)
    if (pathname.endsWith('.br') || pathname.endsWith('.js.gz'))
      throw Object.assign(Error('missing'), { code: 'ENOENT' })
    return Buffer.from('x')
  }, 1)
  const js = '/assets/tiny-12345678.js'
  const css = '/assets/old-12345678.css'
  for (let i = 0; i < 5; i++) {
    const { headers } = await get(js, 'br, gzip')
    assert.equal(headers['Content-Encoding'], undefined)
    assert.equal(headers.Vary, 'Accept-Encoding')
  }
  assert.deepEqual(reads, [js + '.br', js + '.gz', js])
  for (let i = 0; i < 5; i++) {
    assert.equal((await get(css, 'br, gzip')).headers['Content-Encoding'], 'gzip')
  }
  assert.deepEqual(reads.slice(3), [css + '.br', css + '.gz'])
  await get(js, 'br, gzip')
  assert.deepEqual(reads.slice(5), [js + '.br', js + '.gz', js])
})

test('不记录缺失原文、超容量资源或临时读取错误的编码提示', async () => {
  let attempts = 0
  const get = fixture(async ({ pathname }) => {
    if (pathname.endsWith('.br')) {
      attempts++
      if (attempts === 3) throw Object.assign(Error('temporary'), { code: 'EIO' })
      if (attempts >= 4) return Buffer.from('b')
    } else if (attempts > 1) return Buffer.from('oversize')
    throw Object.assign(Error('missing'), { code: 'ENOENT' })
  }, 1)
  const url = '/assets/late-12345678.js'
  await assert.rejects(get(url, 'br'), /missing/)
  assert.equal((await get(url, 'br')).body, 'oversize')
  await assert.rejects(get(url, 'br'), /temporary/)
  assert.equal((await get(url, 'br')).headers['Content-Encoding'], 'br')
  assert.equal(attempts, 4)
})
