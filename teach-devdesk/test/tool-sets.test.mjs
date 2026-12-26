import {test} from 'node:test'
import assert from 'node:assert/strict'
import {builtins,knownSets,knownTools} from '../src/tool-sets.mjs'

test('工具组仅加载目录中存在的标签，去重并丢弃草稿和未知字段',()=>{
  for (const group of builtins) {
    assert.deepEqual(knownTools(group.tabs),group.tabs)
    assert.ok(group.tabs.includes(group.active))
  }
  const item = {name:'我的工具',tabs:['json','bad','json','link'],active:'bad',text:'sample'}
  assert.deepEqual(knownSets([item,item,null,{name:'',tabs:['tree']}]),[
    {name:'我的工具',tabs:['json','link'],active:'json'}
  ])
  assert.deepEqual(knownTools(['unknown',false,123,'__proto__']),[])
})
