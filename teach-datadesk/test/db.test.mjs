import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { readStatement, handle, dispose } from '../server/tool.mjs'
import { orders, products, revenue, csv, sampleSQL } from '../src/db.js'

const request = (endpoint,body,session='test',signal) => handle({path:'/api/'+endpoint,body,session,signal})
const query = (id,sql,signal) => request('query',{id,sql},'test',signal)
const demo = () => request('connect',{engine:'demo'})
after(dispose)

test('accepts a single retrieval, quoted literals and comments', () => {
  assert.equal(readStatement(" SELECT 'drop; delete' AS \"set\"; -- final"), "SELECT 'drop; delete' AS \"set\"")
  assert.equal(readStatement('/* note */ WITH t AS (SELECT 1) SELECT * FROM t;'), '/* note */ WITH t AS (SELECT 1) SELECT * FROM t')
  assert.equal(readStatement("SELECT 'd''Artagnan'"), "SELECT 'd''Artagnan'")
})

test('rejects changes, side effects, unsafe comments and oversized inputs', () => {
  for (const sql of [
    'SELECT 1; DROP TABLE test', 'DELETE FROM x', 'UPDATE t SET x=1', 'SELECT 1; SELECT 2',
    'WITH x AS (DELETE FROM test RETURNING *) SELECT * FROM x',
    'SELECT * INTO t FROM x', 'SELECT * FROM y FOR UPDATE', 'PRAGMA query_only=OFF',
    "SELECT load_extension('x')",'SELECT nextval(1)', 'SELECT 1 /*! comment */',
    "SELECT '", '', undefined, 'SELECT '+ '1'.repeat(32001),
  ]) assert.throws(() => readStatement(sql),{status:400})
})

test('允许 REPLACE 字符串函数并保留只读语句限制', async () => {
  const {id} = await demo()
  const data = await query(id, "SELECT RePlAcE ('abc', 'a', 'd'), replace('hello', 'l', 'L')")
  assert.deepEqual(data.rows, [['dbc','heLLo']])
  for (const sql of [
    'REPLACE INTO t VALUES(1)',
    'WITH x AS (SELECT 1) REPLACE "t"(id) SELECT * FROM x',
    'WITH x AS (SELECT 1) REPLACE t(id) SELECT * FROM x',
    "SELECT replace('abc','a','d'); UPDATE t SET v=1",
  ]) assert.throws(() => readStatement(sql), {status:400})
})

test('built-in store exposes tables, views, primary keys and all examples', async () => {
  const { id,schema } = await demo()
  assert.equal(schema.filter(t => t.kind==='table').length,6)
  assert.equal(schema.filter(t => t.kind==='view').length,2)
  assert.equal(schema.find(t => t.name==='orders').columns[0].pk,true)
  for (const sql of [orders,products,revenue]) {
    const data = await query(id,sql)
    assert.ok(data.rows.length>0)
    assert.equal(data.columns.length,data.rows[0].length)
    assert.equal(data.truncated,false)
  }
  const data = await query(id,orders)
  assert.deepEqual(data.rows[0].slice(0,4),['MO20261208108','林知夏','杭州',599])
  assert.deepEqual((await request('schema',{id})).schema,schema)
})

test('actual SQLite file opens read-only and preserves duplicate column labels, nulls, blobs and int64', async t => {
  const directory = mkdtempSync(join(tmpdir(),'datadesk-'))
  t.after(() => rmSync(directory,{recursive:true,force:true}))
  const path = join(directory,'fixture.db')
  const db = new DatabaseSync(path)
  db.exec("CREATE TABLE sample(i INTEGER PRIMARY KEY,v BLOB); INSERT INTO sample VALUES(9223372036854775807,X'ff');")
  db.close()
  const before = readFileSync(path)
  const { id,schema } = await request('connect',{engine:'sqlite',path})
  assert.equal(schema[0].name,'sample')
  const data = await query(id,'SELECT i, v, NULL AS i FROM sample')
  assert.deepEqual(data.columns,['i','v','i'])
  assert.deepEqual(data.rows,[['9223372036854775807','[二进制 · 1 字节]',null]])
  await assert.rejects(query(id,'DELETE FROM sample'),{status:400})
  await assert.rejects(query(id,'SELECT * FROM missing'),/no such table/)
  assert.deepEqual(readFileSync(path),before)
})

test('connections reject another browser session and become unusable after disconnect', async () => {
  const {id}=await demo()
  await assert.rejects(request('query',{id,sql:'SELECT 1'},'other'),{status:410})
  await assert.rejects(request('disconnect',{id},'other'),{status:410})
  assert.equal((await request('disconnect',{id})).disconnected,true)
  await assert.rejects(query(id,'SELECT 1'),{status:410})
})

test('request limits and cancellation stop unbounded result collection',async () => {
  const {id}=await demo()
  const data=await query(id,'SELECT a.id FROM orders a JOIN orders b')
  assert.equal(data.rows.length,500)
  assert.equal(data.truncated,true)
  const wide=await query(id,"SELECT printf('%10000s','') FROM orders a JOIN orders b")
  assert.ok(wide.rows.length<500 && wide.truncated)
  await assert.rejects(query(id,'SELECT '+Array(129).fill('1').join(',')),/128/)
  const controller = new AbortController()
  const job = query(id,'SELECT count(*) FROM orders a JOIN orders b JOIN orders c JOIN orders d',controller.signal)
  controller.abort()
  await assert.rejects(job,{status:499})
  assert.deepEqual((await query(id,'SELECT 1')).rows,[[1]])
})

test('rejects unsupported engines, bad file paths, bad ports, empty passwords',async () => {
  for (const config of [
    {engine:'unknown'}, {engine:'sqlite',path:'relative.db'}, {engine:'mysql',host:'invalid host',port:3306},
    {engine:'postgres',port:70000,host:'localhost'},
    {engine:'mysql',host:'localhost',port:3306,user:'demo',database:'demo',password:''},
  ]) await assert.rejects(request('connect',config),{status:400})
})

test('preview quotes schema identifiers and CSV neutralizes spreadsheet formulas', () => {
  assert.equal(sampleSQL('postgres',{namespace:'my"db',name:'order'}),'SELECT *\nFROM "my""db"."order"\nLIMIT 100;')
  assert.equal(csv(['=formula','note'],[[null,'line\nnext'],[-1,'example"field'],[1,' +123']]),
    '\uFEFF"\'=formula","note"\r\n"","line\nnext"\r\n"-1","example""field"\r\n"1","\' +123"')
})

test('custom TLS authorities accept only CA certificate PEM and do not reflect malformed input', async () => {
  const config={engine:'mysql',host:'localhost',port:3306,user:'demo',database:'demo',password:'test'}
  for (const ca of ['malformed-cert','-----BEGIN CERTIFICATE-----\nxxxx\n-----END CERTIFICATE-----',
    '-----BEGIN PRIVATE KEY-----\nxxxx\n-----END PRIVATE KEY-----','x'.repeat(65537)]) {
    await assert.rejects(request('connect',{...config,ca}), e => {
      assert.match(e.message,/CA/)
      assert.ok(!e.message.includes(ca))
      return e.status===400
    })
  }
})
