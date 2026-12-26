import test from 'node:test'
import assert from 'node:assert/strict'
import { request, field, samples } from '../src/api-model.mjs'
import { createChecks } from '../src/response-checks.mjs'
import { exportReport, inspect, planRun } from '../src/api-runner.mjs'

const origin = 'http://127.0.0.1:18761'
const env = [field('baseUrl', origin + '/demo')]
const plan = (...indices) => planRun(indices.map(index => ({ spec: samples[index] })), env, origin)

test('batch requires independent explicit approvals and cannot replay', async () => {
  const jobs = [{ spec: samples[2] }]
  const run = planRun(jobs, [field('baseUrl', 'https://example.invalid')], origin)
  let sent = 0
  const send = async () => { sent++; return { status: 201 } }
  for (const options of [{}, { allowExternal: true }, { allowWrite: true }, { allowExternal: 1, allowWrite: true }])
    await assert.rejects(run.run(send, options))
  assert.equal(sent, 0)
  const approved = { allowExternal: true, allowWrite: true }
  assert.equal((await run.run(send, approved))[0].state, 'passed')
  await assert.rejects(run.run(send, approved))
  assert.equal(sent, 1)
  const outside = request('other', 'GET', origin + '/demo/../api/send')
  assert.ok(inspect({ spec: outside }, env, origin).external)
})

test('batch rejects credentials, masked variables, ambiguous inputs, invalid checks and busy tabs', () => {
  const spec = samples[0]
  for (const fields of [
    { token: 'value' }, { auth: 'Basic Auth' }, { headers: [field('AUTHORIZATION', 'value')] },
    { headers: [field('X-Custom', 'value')] }, { headers: [field('Accept', '{{opaque}}')] },
    { url: '{{baseUrl}}/orders?api%5Fkey=hello' }, { url: '{{baseUrl}}/{{opaque}}' },
    { url: 'https://user:pass@example.invalid' }, { url: 'https://example.invalid/?v={{baseUrl}}' },
    { method: 'POST', bodyType: 'JSON', body: '{"token":"value","token":""}' },
    { method: 'POST', bodyType: '文本', body: 'unrecognized' },
    { method: 'POST', bodyType: '表单', form: [field('password', 'value')] },
  ]) assert.throws(() => planRun([{ spec: { ...spec, ...fields } }], [...env, field('opaque','anything')], origin))
  for (const entry of [{ spec, busy: true }, { spec, checks: { status: 'bad', fields: [] } },
    { spec, checks: { status: '2xx', fields: [{ path: '/path', operator: 'equals', expected: 'not JSON' }] } }])
    assert.throws(() => planRun([entry], env, origin))
  assert.throws(() => planRun([{spec}], [field('baseUrl',origin + '/demo?token=hidden')], origin))
})

test('immutable request, environment and check snapshots run in reviewed order one at a time', async () => {
  const spec = structuredClone(samples[0])
  const vars = structuredClone(env)
  const checks = createChecks(spec.id)
  const run = planRun([{ spec, checks }, { spec: samples[8] }], vars, origin)
  spec.method = 'DELETE'
  vars[0].value = 'https://new.invalid'
  checks.fields[0].expected = '"other"'
  run.move(1, 0)
  const sent = []
  let busy = false
  const results = await run.run(async payload => {
    if (busy) throw new Error()
    busy = true
    sent.push([payload.url, payload.method])
    await new Promise(resolve => setImmediate(resolve))
    busy = false
    return { status: 200, body: '{"data":[{"status":"completed"}],"total":12}' }
  })
  assert.deepEqual(sent, [[origin + '/demo/v1/health','GET'], [origin + '/demo/v1/orders?status=completed&limit=10','GET']])
  assert.deepEqual(results.map(r => [r.state,r.total]), [['passed',1],['passed',3]])
})

test('stop aborts current, ignores late response and never dispatches remaining requests', async () => {
  const job = plan(1, 5, 8)
  const pending = Promise.withResolvers()
  let calls = 0
  let signal
  const result = job.run((_, s) => { calls++; signal = s; return pending.promise })
  job.stop()
  assert.ok(signal.aborted)
  pending.resolve({ status: 200 })
  assert.deepEqual((await result).map(r => r.state), ['cancelled','skipped','skipped'])
  assert.equal(calls, 1)
  const early = plan(8)
  early.stop()
  await assert.rejects(early.run(() => calls++))
  assert.equal(calls, 1)
})

test('skip pending or active request, stop on failure, hide raw response and transport errors', async () => {
  const run = plan(1, 5, 0, 8)
  let count = 0
  const result = await run.run(async (_, signal) => {
    if (++count === 1) {
      run.skip(1)
      run.skip(0)
      assert.ok(signal.aborted)
    }
    return { status: 200, body: '{"data":[{"status":"do-not-copy"}]}' }
  })
  assert.equal(count, 2)
  assert.deepEqual(result.map(r => r.state), ['cancelled','skipped','failed','skipped'])
  assert.deepEqual(result[2].failed, [1,2])
  assert.ok(!JSON.stringify(result).includes('do-not-copy'))
  const report = JSON.parse(exportReport(result))
  assert.deepEqual(report.items[2], { index: 3, method: 'GET', state: 'failed', status: 200, checks: 3,
    ms: result[2].ms, failed: [1,2] })
  assert.doesNotMatch(JSON.stringify(report), /do-not-copy|http|订单|customer|demo|completed/)
  const continued = await plan(5, 8).run(async () => { throw new Error('private') }, { stopOnFailure: false })
  assert.deepEqual(continued.map(r => r.state), ['error','error'])
  assert.ok(!JSON.stringify(continued).includes('private'))
})

test('bounded queue and no private environment paths or query values in preview', () => {
  assert.throws(() => planRun(Array(31).fill({spec: samples[8]}), env, origin))
  const row = inspect({spec:samples[0]}, [field('baseUrl', 'https://example.invalid/tenant/private-path')], origin)
  assert.equal(row.target, 'https://example.invalid/…/v1/orders')
  assert.doesNotMatch(JSON.stringify(row), /private-path|completed/)
})

test('运行前检查编码后的正文、自动请求头、超时及消息上限，不复制非活动草稿', async () => {
  const base = request('draft','POST','{{baseUrl}}/v1/orders','{}')
  const entry = overrides => ({spec: { ...base, ...overrides }})
  const blocked = fields => inspect(entry(fields), env, origin).blocked
  assert.match(blocked({body:JSON.stringify('汉'.repeat(175000))}),/512 KiB/)
  assert.match(blocked({bodyType:'表单',form:[field('city','杭'.repeat(60000))]}),/512 KiB/)
  assert.match(blocked({headers:Array(80).fill(field('Accept','text/plain'))}),/80/)
  assert.match(blocked({headers:[field('Accept','\r\n')]}),/请求头/)
  assert.match(blocked({headers:[field('Accept','a'.repeat(4*1024*1024))]}),/请求头/)
  assert.match(blocked({timeout:1.0001}),/毫秒/)
  const draft=entry({ method:'GET', body:'x'.repeat(550000), form:[field('foo','{{var}}',false)] })
  draft.spec.headers[0].note = {toJSON() { throw new Error('inactive notes should never be copied') }}
  await planRun([draft],env,origin).run(async payload => {
    assert.deepEqual(payload.headers,[{key:'Accept',value:'application/json'}])
    assert.equal(payload.body,undefined)
    return {status:200}
  })
})

test('同源示例路径也隐藏环境私有前缀，拦截编码过的授权值和转义字段', () => {
  const privateEnv=[field('baseUrl',origin+'/demo/tenant-private')]
  const row=inspect({spec:samples[0]},privateEnv,origin)
  assert.equal(row.target,origin+'/…/v1/orders')
  for (const spec of [
    request('auth','GET','{{baseUrl}}/test?session=hidden'),
    request('url','GET','{{baseUrl}}/test?scope=Bearer%20hidden'),
    request('path','GET','{{baseUrl}}/Basic%20hidden'),
    request('json','POST','{{baseUrl}}/test','{"note":"Bearer\\u0020hidden"}'),
    request('duplicate','POST','{{baseUrl}}/test','{"a\\u0075th":"hidden","auth":""}'),
  ]) {
    const check=inspect({spec},privateEnv,origin)
    assert.ok(check.blocked)
    assert.doesNotMatch(JSON.stringify(check),/hidden|tenant-private/)
  }
})

test('取消无需等待网关返回，迟到的响应和原始错误信息均不写入报告', {timeout:1500}, async () => {
  const run=plan(8,5)
  const blocked=Promise.withResolvers()
  const request=run.run(()=>blocked.promise)
  run.stop()
  assert.deepEqual((await request).map(r=>r.state),['cancelled','skipped'])
  blocked.resolve({status:200,body:'private text'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(run.read().map(r=>r.state),['cancelled','skipped'])
  const rows=await plan(8).run(()=>{throw Object.assign(new Error('private text'),{status:403})})
  assert.match(rows[0].reason,/重新验证/)
  assert.doesNotMatch(JSON.stringify(rows),/private text/)
  assert.doesNotMatch(exportReport(rows),/重新验证|private text/)
})
