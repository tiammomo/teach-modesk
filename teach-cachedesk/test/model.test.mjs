import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advance, asJSON, bytes, clockLabel, createLab, execute, expire, maxTTL,
  maxItems, orderKey, persist, quote, remaining, writeValue
} from '../model.mjs'

function lab() {
  const state = createLab()
  return {state,run:line=>execute(state,line).data}
}

test('每个实验独立，示例 TTL 到期不提前完成任务', () => {
  const {state,run} = lab()
  assert.equal(run('DBSIZE'),12)
  assert.equal(run('TYPE '+orderKey),'hash')
  assert.equal(run('HGET '+orderKey+' amount'),'599')
  assert.equal(run('TTL '+orderKey),-1)
  assert.equal(run('EXISTS '+orderKey+' '+orderKey),2)
  assert.deepEqual(advance(state,60),['notice:home'])
  assert.equal(run('TTL notice:home'),-2)
  assert.equal(run('TTL flash:inventory'),60)
  assert.equal(state.completed,false)
  assert.equal(clockLabel(state.now),'00:01:00')
  assert.equal(lab().run('TTL notice:home'),60)
})

test('到期边界、修改保留时效、移除时效与推进后的实验完成判定', () => {
  const {state,run} = lab()
  assert.equal(expire(state,orderKey,10),1)
  assert.equal(run('HSET '+orderKey+' amount 88'),0)
  advance(state,9)
  assert.equal(remaining(state,orderKey),1)
  assert.equal(persist(state,orderKey),1)
  advance(state,10)
  assert.equal(state.completed,false)
  assert.equal(run('HGET '+orderKey+' amount'),'88')
  assert.equal(run('expire '+orderKey+' 1'),1)
  assert.deepEqual(advance(state,1),[orderKey])
  assert.equal(run('HGET '+orderKey+' amount'),null)
  assert.equal(state.completed,true)
})

test('SET 覆盖类型并移除截止时间，非法 EX 不改变原记录', () => {
  const {state,run} = lab()
  run('EXPIRE '+orderKey+' 5')
  assert.throws(()=>run('SET '+orderKey+' test EX 0'), /有效期/)
  assert.equal(run('TTL '+orderKey),5)
  assert.equal(run('TYPE '+orderKey),'hash')
  assert.equal(run('SET '+orderKey+' "quoted text"'),'OK')
  assert.equal(run('GET '+orderKey),'quoted text')
  assert.equal(run('TTL '+orderKey),-1)
  assert.equal(run('SET x 2 ex 30'),'OK')
  assert.equal(run('PERSIST x'),1)
  assert.equal(run('PERSIST x'),0)
  assert.equal(run('EXPIRE x -1'),1)
  assert.equal(run('EXPIRE missing 4'),0)
  assert.equal(run('DEL '+orderKey+' '+orderKey),1)
  advance(state,50)
  assert.equal(state.completed,false)
})

test('计数器支持 64 位边界与过期时间', () => {
  const {run} = lab()
  assert.equal(run('INCR nonexisting'),'1')
  run('SET i 9223372036854775806 EX 60')
  assert.equal(run('INCR i'),'9223372036854775807')
  assert.throws(()=>run('INCR i'),/64 位/)
  assert.equal(run('TTL i'),60)
  assert.equal(run('GET i'),'9223372036854775807')
  run('SET notNum abc')
  assert.throws(()=>run('INCR notNum'),/整数/)
})

test('哈希按字段更新，特殊名称保留为普通数据', () => {
  const {state,run} = lab()
  assert.equal(run("HSET bag __proto__ 1 status '已 完成' status done"),2)
  assert.equal(run('HSET bag __proto__ 2'),0)
  assert.equal(run('HGET bag __proto__'),'2')
  assert.deepEqual(run('HGETALL bag'),['__proto__','2','status','done'])
  assert.deepEqual(Object.keys(asJSON(state.keys.get('bag'))),['__proto__','status'])
  assert.throws(()=>run('GET bag'), /WRONGTYPE/)
  assert.throws(()=>run('HSET bag unpaired'), /用法/)
  assert.equal(run('HGET bag missing'),null)
})

test('列表两端写入和移除、负数闭区间、空列表自动删键', () => {
  const {run} = lab()
  assert.equal(run('LPUSH list a b c'),3)
  assert.equal(run('RPUSH list d e'),5)
  assert.deepEqual(run('LRANGE list 0 -1'),['c','b','a','d','e'])
  assert.deepEqual(run('LRANGE list -2 100'),['d','e'])
  assert.deepEqual(run('LRANGE list 0 -10'),[])
  assert.equal(run('LLEN list'),5)
  assert.equal(run('RPOP list'),'e')
  for(const item of ['c','b','a','d',null]) assert.equal(run('LPOP list'),item)
  assert.equal(run('TYPE list'),'none')
})

test('集合去重、删除最后一项清除整个键', () => {
  const {run}=lab()
  assert.equal(run('SADD a b b c'),2)
  assert.equal(run('SADD a c'),0)
  assert.equal(run('SCARD a'),2)
  assert.equal(run('SREM a c c'),1)
  assert.deepEqual(run('SMEMBERS a'),['b'])
  assert.equal(run('SREM a b'),1)
  assert.equal(run('EXISTS a'),0)
})

test('引用与转义、未知命令、输入上限和异常不改变时钟', () => {
  const {state,run}=lab()
  for(const key of ['中文 键','quote"field',"can't",'path\\example']) {
    assert.equal(run('SET '+quote(key)+' ""'),'OK')
    assert.equal(run('GET '+quote(key)),'')
  }
  assert.equal(bytes('杭州'),6)
  assert.throws(()=>run('unsupported x y'), /不支持/)
  assert.throws(()=>run('SET x "oops'), /引号/)
  assert.throws(()=>run('SET x '+'a'.repeat(8192)), /8192/)
  for(const n of [0,-1,'abc',0.5,maxTTL+1]) assert.throws(()=>advance(state,n))
  assert.equal(state.now,0)
})

test('创建和编辑校验失败不会部分写入', () => {
  const {state,run}=lab()
  assert.throws(()=>writeValue(state,orderKey,'string','x',{createOnly:true}), /已存在/)
  assert.throws(()=>writeValue(state,orderKey,'hash',[['a','1'],['a','2']]), /重复/)
  assert.throws(()=>writeValue(state,'large','string','a'.repeat(66000)),/64 KiB/)
  assert.throws(()=>writeValue(state,'','string',''), /键名/)
  assert.throws(()=>writeValue(state,'s','set',['a','a']), /重复/)
  writeValue(state,'big','list',Array(maxItems).fill('v'))
  assert.throws(()=>run('LPUSH big z'), /256/)
  assert.equal(run('LLEN big'),maxItems)
  assert.equal(run('HGET '+orderKey+' amount'),'599')
})
