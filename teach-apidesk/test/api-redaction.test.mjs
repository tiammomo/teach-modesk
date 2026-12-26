import test from 'node:test'
import assert from 'node:assert/strict'
import {
  request, field, withoutAuth, hasSensitiveFields, messageSnapshot, withParams, compile, samples,
} from '../src/api-model.mjs'

const target = 'http://127.0.0.1/demo'

test('templated header names cannot preserve literal credentials or change the live editor', () => {
  const spec = request('headers','GET',target)
  spec.headers = [
    field('{{headerName}}','test-only'),
    field('X-{{name}}','disabled-example',false),
    field('{{headerName2}}','{{value}}'),
    field('Authorization','Bearer example'),
  ]
  const clean = withoutAuth(spec)
  assert.deepEqual(clean.headers,[field('{{headerName2}}','{{value}}')])
  assert.equal(spec.headers[0].value,'test-only')
  assert.equal(JSON.stringify(clean).includes('test-only'),false)
})

test('templated query, fragment, form and JSON keys require an empty value or variable', () => {
  const req = request('fields','POST',target)
  for (const value of ['example','{{safe}}-suffix','{{a}}{{b}}','','{{safe}}']) {
    const expected = value!=='' && value!=='{{safe}}'
    const encoded = encodeURIComponent(value)
    for (const item of [
      request('url','GET',target+'?{{name}}='+encoded),
      request('fragment','GET',target+'#{{name}}='+encoded),
      {...req,form:[field('prefix-{{name}}',value)],bodyType:'表单'},
      {...req,body:'{{name}}='+encoded,bodyType:'文本'},
      {...req,body:JSON.stringify([{'{{name}}':value}]),bodyType:'JSON'},
    ]) assert.equal(hasSensitiveFields(item),expected)
  }
})

test('redaction recognizes earlier duplicate and escaped credential keys without reserializing JSON', () => {
  const sensitive = body => hasSensitiveFields(request('body','POST',target,body))
  assert.equal(sensitive('{"password":"example","password":"{{pass}}"}'),true)
  assert.equal(sensitive('{"nested":{"pass\\u0077ord":1234},"nested":{}}'),true)
  assert.equal(sensitive('{"password":"","password":"{{pass}}"}'),false)
  assert.equal(sensitive(JSON.stringify({note:'Example "password": "text"'})),false)
  assert.equal(sensitive('{"city":"杭州","city":"上海"}'),false)
  assert.equal(sensitive('{"{{field}}":null}'),true)
})

test('snapshot excludes notes, disabled rows and inactive body and auth values, retaining real changes', () => {
  const spec=request('test','POST',target+'?city=A+B&flag')
  spec.bodyType='表单'
  spec.form=[field('tag','first'),field('tag','unused',false)]
  spec.headers.push(field('X-Foo','unused',false))
  const before=messageSnapshot(spec)
  spec.params[0].note='仅说明'
  spec.url=withParams(spec.url,spec.params)
  spec.form[0].note='说明'
  spec.headers[0].note='说明'
  spec.headers[1].value=spec.form[1].value=spec.body=spec.token=spec.password='inactive'
  assert.equal(messageSnapshot(spec),before)
  spec.form[0].value='second'
  assert.notEqual(messageSnapshot(spec),before)
  spec.form[0].value='first'
  spec.headers[1].enabled=true
  assert.notEqual(messageSnapshot(spec),before)
})

test('sample lineage survives copying but never enters the outbound payload', () => {
  const spec=withoutAuth(samples.find(s => s.method==='DELETE'))
  delete spec.id
  assert.equal(spec.example,true)
  assert.equal('example' in compile(spec,[field('baseUrl',target)]),false)
})
