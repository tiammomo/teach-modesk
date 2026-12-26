import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, readdir, mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { createCompute } from '../runtime/compute.mjs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// This test uses real, short-lived CPU workers. Keep bytecode out of the
// user's cache and do not depend on a GPU, a model server or external data.
const tmp = await mkdtemp(join(tmpdir(), 'modesk-queue-test-'))
const windows = process.platform === 'win32'
const cacheParent = windows ? join(tmp, 'Temp') : tmp
if (windows) {
  process.env.LOCALAPPDATA = tmp
  await mkdir(cacheParent)
}
process.env.TMPDIR = tmp
process.env.DESK_CPU_ONLY = '1'
const active = new Set()
let peak = 0,
  workers = 0,
  probes = 0
const compute = createCompute({
  runProcess(file, args, options, callback) {
    const child = execFile(file, args, options, (...values) => {
      active.delete(child)
      callback(...values)
    })
    if (args.includes('--status')) probes++
    else {
      active.add(child)
      peak = Math.max(peak, active.size)
      workers++
    }
    return child
  },
})
const server = createServer((req, res) => compute.handle(req, res, origin))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const headers = { origin, 'content-type': 'application/json', 'x-desk-lab': '1' }
const read = async () =>
  fetch(origin + '/accelerator/status', { headers, signal: AbortSignal.timeout(15000) }).then((res) =>
    res.json(),
  )
const post = (token, params, signal) =>
  fetch(origin + '/accelerator/run', {
    method: 'POST',
    headers: { ...headers, 'x-desk-job': token },
    body: JSON.stringify({ id: 'gpu', device: 'cpu', params }),
    signal: AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]),
  })
    .then(async (res) => ({ status: res.status, ...(await res.json()) }))
    .catch((e) => e.name)
async function wait(test, ms = 4000) {
  const start = performance.now()
  for (;;) {
    if (await test()) return
    assert.ok(performance.now() - start < ms)
    await delay(8)
  }
}
const small = { size: 262144, steps: 1 }
let finished = 0,
  cancelled = 0,
  full = 0,
  duplicate = 0
try {
  const checks = await Promise.all(Array.from({ length: 12 }, read))
  assert.ok(
    checks.every((result) => result.ready),
    '请先运行 npm run setup:compute 或设置 DESK_PYTHON',
  )
  assert.equal(probes, 1)
  for (let i = 0; i < 8; i++) {
    const run = new AbortController(),
      queued = new AbortController()
    const start = post('first', { seconds: 5 }, run.signal)
    await wait(async () => !!(await read()).active)
    const waiting = post('second', small, queued.signal)
    await wait(async () => (await read()).waiting === 1)
    const a = post('third', small)
    const b = post('fourth', small)
    await wait(async () => (await read()).waiting === 3)
    assert.equal((await post('third', small)).status, 409)
    duplicate++
    assert.equal((await post('fifth', small)).status, 429)
    full++
    queued.abort()
    assert.equal(await waiting, 'AbortError')
    cancelled++
    await wait(async () => (await read()).waiting === 2)
    run.abort()
    assert.equal(await start, 'AbortError')
    cancelled++
    for (const j of [a, b]) {
      const out = await j
      assert.equal(out.status, 200)
      assert.ok(out.result.maxError < 1e-5)
      finished++
    }
    const state = await read()
    assert.equal(state.active, null)
    assert.equal(state.waiting, 0)
    assert.equal(state.history.length, Math.min(20, (i + 1) * 4))
  }
  assert.equal(peak, 1)
  assert.equal(active.size, 0)
} finally {
  compute.close()
  server.close()
  server.closeAllConnections()
  try {
    await wait(async () => active.size === 0 && (await readdir(cacheParent)).length === 0)
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 })
  }
}
console.log({
  workers,
  probes,
  peak,
  finished,
  cancelled,
  full,
  duplicate,
  inFlight: active.size,
  cacheRemoved: true,
})
