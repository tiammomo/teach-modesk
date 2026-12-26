import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handle,dispose,readStatement } from '../server/tool.mjs'
import { readSchema } from '../server/db-schema.mjs'
import { relationGraph, tableId, joinSQL, searchTables, diagram } from '../src/dbRelations.js'

const request=(path,body) => handle({path:'/api/'+path,body,session:'relations'})
after(dispose)

test('示例关系图直接读取 SQLite 外键，关联字段与只读 JOIN 一致', async () => {
  const {id,schema}=await request('connect',{engine:'demo'})
  const graph=relationGraph(schema)
  assert.equal(graph.tables.length,6)
  assert.equal(graph.count,5)
  const orders=graph.tables.find(t=>t.name==='orders')
  assert.equal(orders.indexes[0].unique,true)
  assert.deepEqual(orders.indexes[0].columns,['order_no'])
  const links=graph.links.get(orders)
  assert.equal(links.length,4)
  assert.equal(links[0].to.name,'customers')
  assert.equal(searchTables(graph.tables,'CUSTOMER_ID')[0].field,'customer_id')
  const sql=joinSQL('demo',links[0])
  assert.match(sql,/src\."customer_id" = dst\."id"/)
  const {rows}=await request('query',{id,sql})
  assert.equal(rows.length,100)
  assert.ok(rows.every(row=>row[2]===row[9]))
  const chart=diagram(orders,links,links[0])
  assert.equal(chart.cards.length,5)
  assert.equal(chart.paths.length,4)
  assert.equal(chart.paths.filter(item=>item.active).length,1)
  await request('disconnect',{id})
})

test('文件库解析省略目标列的复合键、大小写、引号、自引用和表达式索引，不猜测无效关系', async t => {
  const folder=mkdtempSync(join(tmpdir(),'desk-relationships-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const path=join(folder,'test.db')
  const db=new DatabaseSync(path)
  db.exec(`
    CREATE TABLE "Store""Room" (site TEXT, region TEXT, PRIMARY KEY(region,site));
    CREATE TABLE items (a TEXT,b TEXT,FOREIGN KEY(a,b) REFERENCES "store""room");
    CREATE TABLE tree (id INTEGER PRIMARY KEY,parent INTEGER REFERENCES TREE(ID));
    CREATE TABLE unresolved (id INTEGER REFERENCES missing(id));
    CREATE TABLE orphan (customer_id INTEGER);
    CREATE INDEX item_idx ON items(lower(b),a) WHERE a IS NOT NULL;
    INSERT INTO "Store""Room" VALUES ('west','a');
    INSERT INTO items VALUES ('a','west');
    INSERT INTO tree VALUES (1,NULL),(2,1);`)
  db.close()
  const {id,schema}=await request('connect',{engine:'sqlite',path})
  const graph=relationGraph(schema)
  assert.equal(graph.count,2)
  const find=name => graph.tables.find(t=>t.name===name)
  const items=find('items')
  assert.deepEqual(items.indexes[0].columns,[null,'a'])
  assert.equal(items.indexes[0].partial,true)
  const [link]=graph.links.get(items)
  assert.deepEqual(link.targetColumns,['region','site'])
  const sql=joinSQL('sqlite',link)
  assert.ok(sql.includes('JOIN "Store""Room" AS dst'))
  assert.deepEqual((await request('query',{id,sql})).rows,[['a','west','west','a']])
  const [self]=graph.links.get(find('tree'))
  assert.equal(self.from,self.to)
  assert.deepEqual((await request('query',{id,sql:joinSQL('sqlite',self)})).rows,[[2,1,1,null]])
  assert.equal(find('unresolved').metadataIncomplete,true)
  assert.equal(find('orphan').foreignKeys.length,0)
  await request('disconnect',{id})
})

test('同名跨模式表按实际身份匹配，不泄露不可见表、不可见列和半条外键', async () => {
  const parts=[
    [['a.b','c','table','id','int',true],['a','b.c','table','ref','int',false]],
    [['a','b.c','confirmed',1,'ref','a.b','c','id'],
     ['a','b.c','partial',1,'ref','a.b','c','id'],['a','b.c','partial',2,'ref','a.b','c','SECRET'],
     ['a','b.c','denied',1,'ref','a.b','SECRET','id']],
    [['a','b.c','idx',1,'SECRET',false,false,false]],
  ]
  const schema=await readSchema('postgres',()=>parts.shift())
  assert.notEqual(tableId(schema[0]),tableId(schema[1]))
  assert.equal(JSON.stringify(schema).includes('SECRET'),false)
  assert.equal(schema[1].foreignKeys.length,1)
  assert.equal(schema[1].metadataIncomplete,true)
  const [link]=relationGraph(schema).links.get(schema[1])
  assert.ok(joinSQL('postgres',link).includes('FROM "a"."b.c" AS src\nJOIN "a.b"."c" AS dst'))
  const mysql={...link,from:{...link.from,name:'multi`part'}}
  assert.ok(readStatement(joinSQL('mysql',mysql)).includes('`multi``part`'))
})

test('元数据失败或过多时仍返回字段，拒绝截断约束，图中可切换到未展示的外键', async () => {
  let count=0
  const schema=await readSchema('mysql',()=>{
    if (count++===0) return [['','items','table','id','int',true]]
    if (count===2) return Array(5001).fill(['','items','x',1,'id','','items','id'])
    throw new Error('metadata denied')
  })
  assert.equal(schema[0].metadataIncomplete,true)
  assert.equal(schema[0].foreignKeys.length,0)
  const [main]=schema
  main.foreignKeys=Array.from({length:20},(_,i)=>({name:String(i),columns:['id'],target:main,targetColumns:['id']}))
  const links=relationGraph(schema).links.get(main)
  const layout=diagram(main,links,links.at(-1))
  assert.equal(layout.cards.length,4)
  assert.ok(layout.paths.some(path=>path.active && path.link===links.at(-1)))
})
