import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newLayout, layoutForRun, toggleColumn, visibleIndices, exportData, boundedWidth, fitWidth} from '../src/dbLayout.js'
import {sortRows} from '../src/dbResults.js'
import {readScript, tab, dirty, scriptTitle} from '../src/db.js'

test('column visibility uses stable source indexes, protects the last column and clears a hidden sort', () => {
  const state=newLayout()
  const labels=['id','id','']
  state.sortBy=0
  toggleColumn(state,0,labels.length)
  toggleColumn(state,2,labels.length)
  toggleColumn(state,1,labels.length)
  assert.equal(state.sortBy,-1)
  assert.deepEqual(visibleIndices(labels,state.hidden),[1])
  toggleColumn(state,0,labels.length)
  assert.deepEqual(visibleIndices(labels,state.hidden),[0,1])
  assert.equal(boundedWidth(-500),88)
  assert.equal(boundedWidth(1000),720)
  assert.equal(fitWidth('x',[['字'.repeat(1000)]],0),720)
})

test('result refresh preserves layout only for identical query and ordered columns', () => {
  const state={...newLayout(),pageSize:50,page:2,filter:'x',widths:{0:200},hidden:[1]}
  const next=layoutForRun(['a','b'],['a','b'],state,true)
  assert.deepEqual(next.hidden,[1])
  assert.equal(next.widths[0],200)
  assert.equal(next.page,1)
  assert.equal(next.filter,'')
  assert.equal(next.pageSize,50)
  assert.deepEqual(layoutForRun(['a','b'],['b','a'],state,true).hidden,[])
  assert.deepEqual(layoutForRun(['a','b'],['a','b'],state,false).widths,{})
})

test('JSON and CSV honor projection, retaining duplicate headers and typed values in JSON', () => {
  const columns=['id','hidden','id','']
  const rows=[[null,'private','NULL',''],[0,'private',false,'=1+2']]
  const projected=JSON.parse(exportData(columns,rows,[0,2,3],'json'))
  assert.deepEqual(projected,{columns:['id','id',''],rows:[[null,'NULL',''],[0,false,'=1+2']]})
  const csv=exportData(columns,rows,[0,2,3],'csv')
  assert.match(csv,/^\uFEFF"id","id",""/)
  assert.ok(!csv.includes('private'))
  assert.ok(csv.includes("'=1+2"))
})

test('precise decimal and big-integer text values sort as numbers, NULL stays last', () => {
  const data=[['1.2'],['1.12'],['-1.1'],['-1.09'],['9007199254740993'],['9007199254740992'],[null]]
  assert.deepEqual(sortRows(data,0,true).map(row=>row[0]),
    ['-1.1','-1.09','1.12','1.2','9007199254740992','9007199254740993',null])
})

test('opening UTF-8 SQL is inert, names sanitized, edits reversible, large/binary files rejected', async () => {
  const input=await readScript(new File(['\uFEFF-- 示例\r\nSELECT 1;'],'测试.sql'))
  assert.deepEqual(input,{title:'测试',sql:'-- 示例\nSELECT 1;'})
  assert.equal(scriptTitle('a/b:c.sql'),'a_b_c')
  const item=tab(input.title,input.sql)
  assert.equal(item.result,null)
  assert.equal(dirty(item),false)
  item.sql='SELECT 2;'
  assert.equal(dirty(item),true)
  item.sql=input.sql
  assert.equal(dirty(item),false)
  await assert.rejects(readScript(new File([new Uint8Array([255])],'x.sql')),/UTF-8/)
  await assert.rejects(readScript(new File(['SELECT\0'],'x.sql')),/二进制/)
  await assert.rejects(readScript(new File(['x'.repeat(256*1024+1)],'x.sql')),/256 KiB/)
})

test('初始列宽达到上限后停止读取，其后显式适应内容仍可继续扩展', () => {
  let reads = 0
  const rows = [['W'.repeat(50)], { get 0() { reads++; return 'W'.repeat(100) } }]
  assert.equal(fitWidth('col', rows, 0, 272), 272)
  assert.equal(reads, 0)
  assert.equal(fitWidth('col', rows, 0), 720)
  assert.equal(reads, 1)
})
