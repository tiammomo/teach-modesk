import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { handle, dispose, planStatement } from '../server/tool.mjs'
import { parsePlan, planRows } from '../src/dbPlan.js'
import { columnSummary } from '../src/dbResults.js'
import { products } from '../src/db.js'

const request=(path,body,session='test',signal) => handle({path:'/api/'+path,body,session,signal})
after(dispose)

test('计划语句由服务端构造，拒绝自带选项、写操作、多语句及不安全注释', () => {
  for (const [engine,prefix] of [
    ['postgres','EXPLAIN (FORMAT JSON)'],['mysql','EXPLAIN FORMAT=JSON'],['sqlite','EXPLAIN QUERY PLAN'],
  ]) {
    assert.equal(planStatement(engine,'SELECT 1;'),prefix+' SELECT 1')
    for (const sql of ['EXPLAIN ANALYZE SELECT 1','ANALYZE','SELECT 1; SELECT 2',
      'WITH c AS (DELETE FROM t RETURNING *) SELECT * FROM c','SELECT * INTO x FROM y',
      'SELECT * FROM x FOR UPDATE','SELECT 1 /*! DROP TABLE y */','SELECT pg_sleep(2)']) {
      assert.throws(() => planStatement(engine,sql),{status:400})
    }
  }
  assert.throws(() => planStatement('other','SELECT 1'))
})

test('SQLite 仅生成计划，不求值查询表达式，沿用连接会话和取消逻辑',async () => {
  const {id}=await request('connect',{engine:'demo'})
  const sql='SELECT abs(-9223372036854775808)'
  const output=await request('plan',{id,sql,analyze:true,engine:'postgres'})
  assert.ok(output.rows[0][3].includes('CONSTANT ROW'))
  await assert.rejects(request('query',{id,sql}),/integer overflow/)
  await assert.rejects(request('plan',{id,sql},'unrelated'),{status:410})
  await assert.rejects(request('plan',{id,sql:'UPDATE orders SET amount=1'}),{status:400})
  const task=new AbortController()
  const pending=request('plan',{id,sql},'test',task.signal)
  task.abort()
  await assert.rejects(pending,{status:499})
  const data=await request('plan',{id,sql:products})
  const {nodes,raw}=parsePlan('demo',data)
  assert.deepEqual(JSON.parse(raw).rows,data.rows)
  assert.ok(nodes.some(row => row.kind==='temp'))
  const child=nodes.find(row => row.kind==='index')
  assert.ok(nodes[child.parent].branch)
  const folded=new Set([child.parent])
  assert.equal(planRows(nodes,'',folded).includes(child),false)
  assert.ok(planRows(nodes,'primary key',folded).includes(child))
  await request('disconnect',{id})
  await assert.rejects(request('plan',{id,sql}),{status:410})
})

test('PostgreSQL JSON 按父子顺序展开，保留估算值，支持属性检索',() => {
  const raw=JSON.stringify([{Plan:{'Node Type':'Nested Loop','Plan Rows':0,Plans:[
    {'Node Type':'Seq Scan','Relation Name':'orders',Filter:'amount > 50'},
    {'Node Type':'Index Scan','Index Name':'customers_pkey'},
  ]}}])
  const view=parsePlan('postgres',{rows:[[raw]]})
  assert.equal(view.raw,raw)
  assert.deepEqual(view.nodes.map(n => n.kind),['join','scan','index'])
  assert.equal(view.nodes[0].properties['Plan Rows'],0)
  assert.deepEqual(view.nodes.map(n => n.parent),[undefined,0,0])
  assert.equal(planRows(view.nodes,'amount',new Set())[0].id,1)
})

test('MySQL JSON 识别嵌套循环和访问策略，深层及未知格式保留原文',() => {
  const raw=JSON.stringify({query_block:{ordering_operation:{using_filesort:true,nested_loop:[
    {table:{table_name:'orders',access_type:'ALL'}},
    {table:{table_name:'products',access_type:'eq_ref',key:'PRIMARY',cost_info:{read_cost:'1.00'}}},
  ]}}})
  const view=parsePlan('mysql',{rows:[[raw]]})
  assert.deepEqual(view.nodes.map(n => n.kind),['part','sort','join','scan','index'])
  assert.equal(view.nodes.at(-1).properties.cost_info.read_cost,'1.00')
  for (const invalid of ['not-json','{}','{"query_block":'+'{"q":'.repeat(70)+'{}'+'}'.repeat(71)]) {
    const fallback=parsePlan('mysql',{rows:[[invalid]]})
    assert.equal(fallback.raw,invalid)
    assert.ok(fallback.error)
    assert.deepEqual(fallback.nodes,[])
  }
})

test('统计保留空值、空串、重名列位置、数字与文本类型差别',() => {
  const rows=[[null,2],['NULL',null],['',4],['1',0],[1,3],[1,4]]
  const {distinct,empty,nulls,choices,min}=columnSummary(rows,0)
  assert.deepEqual({distinct,empty,nulls,min},{distinct:4,empty:1,nulls:1,min:null})
  assert.deepEqual(choices[0],{value:1,count:2,label:'1'})
  const numbers=columnSummary(rows,1)
  assert.equal(numbers.min,0)
  assert.equal(numbers.max,4)
  assert.equal(columnSummary([],0).min,null)
})

test('计划保留大整数估算与 MySQL 信息节点，异常输出可回退到原文', () => {
  const raw='[{"Plan":{"Node Type":"Seq Scan","Plan Rows":9007199254740993}}]'
  const view=parsePlan('postgres',{rows:[[raw]]})
  assert.equal(view.nodes[0].properties['Plan Rows'],'9007199254740993')
  assert.equal(planRows(view.nodes,'9007199254740993',new Set()).length,1)
  const info=JSON.stringify({query_block:{nested_loop:[{message:'No tables used'}]}})
  const mysql=parsePlan('mysql',{rows:[[info]]})
  assert.equal(planRows(mysql.nodes,'No tables used',new Set()).length,1)
  const sqlite=parsePlan('sqlite',{rows:[[0,0,0,null]]})
  assert.ok(sqlite.error)
  assert.equal(JSON.parse(sqlite.raw).rows[0][3],null)
  const malformed='[{"Plan":{"Node Type":"Seq Scan","Output":'+'['.repeat(70)+'1'+']'.repeat(70)+'}}]'
  const guarded=parsePlan('postgres',{rows:[[malformed]]})
  assert.equal(guarded.raw,malformed)
  assert.ok(guarded.error)
})

test('十进制文本范围保留精度和原文，不改变频次排序及混合类型', () => {
  const rows=['9007199254740993.010','-0.002500','9007199254740993.011','-0.003',null,'-0.002500'].map(v=>[v])
  const stats=columnSummary(rows,0)
  assert.equal(stats.decimalText,true)
  assert.equal(stats.min,'-0.003')
  assert.equal(stats.max,'9007199254740993.011')
  assert.equal(stats.choices[0].value,'-0.002500')
  for (const value of [true,3,'','ABC','1e2']) assert.equal(columnSummary([...rows,[value]],0).min,null)
})

test('十进制范围保留等值字符串的稳定排序首尾', () => {
  const stats = columnSummary(['-0.0', '1.000', '0', '01.0'].map(value => [value]), 0)
  assert.equal(stats.min, '-0.0')
  assert.equal(stats.max, '01.0')
})
