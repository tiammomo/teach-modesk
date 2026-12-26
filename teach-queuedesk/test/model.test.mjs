import test from 'node:test'
import assert from 'node:assert/strict'
import {
  act, counts, exceptions, filterMessages, incident, makeLab, maxAttempts, maxMessages,
  parseBody, prettyTime, publish, queues
} from '../model.mjs'

const seed = lab => lab.messages.find(msg => msg.id === incident)
const send = lab => publish(lab, 'notify.order', 'order.created', '{"amount":599}')

test('异常列表优先显示死信，恢复后保留投递轨迹', () => {
  const lab = makeLab()
  assert.deepEqual(counts(lab.messages.filter(m => m.queue === 'notify.order')),
    {ready:5,pending:1,acked:4,retry:1,dead:1})
  const dead = seed(lab)
  assert.equal(dead.stage,'dead')
  assert.equal(dead.attempts,maxAttempts)
  assert.equal(dead.body.traceId,'tr-order-108')
  assert.equal(dead.events.filter(e => e.note.includes('503')).length,3)
  const other = lab.messages.find(m => m.stage === 'pending')
  assert.equal(act(lab,other.id,'ack').stage,'acked')
  assert.deepEqual(exceptions(lab.messages).map(m => m.stage),['dead', 'retry'])
  lab.mailDown = false
  assert.equal(act(lab,incident,'requeue').stage,'ready')
  assert.deepEqual(exceptions(lab.messages).map(m => m.stage),['retry'])
  assert.equal(dead.attempts,0)
  assert.equal(dead.rounds,1)
  assert.equal(act(lab,incident,'deliver').stage,'pending')
  assert.equal(dead.stage,'pending')
  assert.equal(act(lab,incident,'ack').events.at(-1).title,'确认 ACK')
  assert.equal(dead.stage,'acked')
  assert.throws(() => act(lab,incident,'ack'),/状态/)
  assert.deepEqual(filterMessages(lab.messages,'acked','MO20261208108 tr-order-108'),[dead])
  const fresh = makeLab()
  assert.equal(exceptions(fresh.messages)[0].id,incident)
  assert.equal(seed(fresh).stage,'dead')
})

test('服务故障和主动拒绝均累计投递次数，只有死信重投重置次数', () => {
  const lab=makeLab()
  const m=send(lab)
  act(lab,m.id,'deliver')
  assert.equal(m.stage,'retry')
  assert.equal(m.attempts,1)
  lab.mailDown=false
  for(let i=2;i<=3;i++) {
    act(lab,m.id,'requeue')
    assert.equal(m.attempts,i-1)
    act(lab,m.id,'deliver')
    act(lab,m.id,'nack')
    assert.equal(m.stage, i===3 ? 'dead' : 'retry')
  }
  const before=structuredClone(m.body)
  act(lab,m.id,'requeue')
  act(lab,m.id,'deliver')
  assert.equal(m.attempts,1)
  assert.deepEqual(m.body,before)
  assert.equal(act(lab,m.id,'ack').stage,'acked')
})

test('各队列的故障隔离，已处理的通知在服务变更后仍可确认', () => {
  const lab=makeLab()
  assert.equal(lab.mailDown,true)
  for (const queue of queues.slice(1)) {
    const msg=publish(lab,queue.id,queue.event,'{}')
    act(lab,msg.id,'deliver')
    assert.equal(msg.stage,'pending')
  }
  lab.mailDown=false
  const m=send(lab)
  act(lab,m.id,'deliver')
  lab.mailDown=true
  act(lab,m.id,'ack')
  assert.equal(m.stage,'acked')
})

test('非法流转不修改任何消息、时钟或队列统计', () => {
  const lab=makeLab()
  const before=structuredClone(lab)
  const allowed={ready:['deliver'],pending:['ack','nack'],acked:[],dead:['requeue'],retry:['requeue']}
  for (const m of lab.messages) {
    for (const command of ['deliver','ack','nack','requeue','unknown']) {
      if (!allowed[m.stage].includes(command)) assert.throws(()=>act(lab,m.id,command), /状态/)
    }
  }
  assert.throws(()=>act(lab,'missing','ack'),/不存在/)
  assert.deepEqual(lab,before)
})

test('校验消息格式、安全范围和容量，非法发布不占用消息 ID', () => {
  const lab=makeLab()
  const before=structuredClone(lab)
  for(const text of ['','1','[]','null','{invalid}','{"id":9007199254740993}', '{"n":1e999}',
    JSON.stringify({s:'中'.repeat(3000)}),'{"a":'.repeat(17)+'1'+'}'.repeat(17)]) {
    assert.throws(()=>publish(lab,'notify.order','order.created',text))
  }
  assert.throws(()=>publish(lab,'missing','event','{}'),/队列/)
  assert.throws(()=>publish(lab,'notify.order','invalid name','{}'),/事件名/)
  assert.deepEqual(lab,before)
  assert.deepEqual(parseBody('{"id":"9007199254740993"}'),{id:'9007199254740993'})
  while(lab.messages.length < maxMessages) send(lab)
  assert.throws(()=>send(lab),/上限/)
  assert.equal(new Set(lab.messages.map(m=>m.id)).size, maxMessages)
})

test('多关键词按状态检索，结果按最近操作排序，历史与时钟有界可读', () => {
  const lab=makeLab()
  const m=send(lab)
  assert.equal(filterMessages(lab.messages,'ready','  ORDER   599 ').at(0),m)
  assert.equal(filterMessages(lab.messages,'','')[0],m)
  assert.equal(filterMessages(lab.messages,'acked','tr-order-108').length,0)
  for(let i=0;i<17;i++){
    act(lab,m.id,'deliver')
    act(lab,m.id,'requeue')
  }
  assert.equal(m.events.length,32)
  assert.equal(prettyTime(23*3600+59*60+59),'23:59:59')
  assert.equal(prettyTime(24*3600+1),'+1d 00:00:01')
})
