import test from 'node:test'
import assert from 'node:assert/strict'
import { issueFor, projectRows, projectServices } from '../src/compose.mjs'

function row(name, state, status, service='api') {
  return { name, id:name, state, status, service, project:'shop', image:'store:v1', ports:'8080/tcp' }
}

const replicas = [
  row('api-a','running','Up 2 hours (healthy)'),
  row('api-b','running','Up 10 minutes (unhealthy)'),
  row('batch','exited','Exited (0) 2 minutes ago','jobs'),
  row('api-c','exited','Exited (12) 4 seconds ago'),
  row('api-d','restarting','Restarting (1) 3 seconds ago'),
  row('other','paused','Up 2 days (Paused)','')
]

test('Compose 服务汇总区分运行、检查失败、正常退出与无服务标签',()=>{
  const groups = projectServices(replicas)
  assert.deepEqual(groups.map(g=>[g.name,g.running,g.issues,g.members.length]), [
    ['api',2,3,4],['jobs',0,0,1],['',0,0,1]
  ])
  assert.equal(issueFor(replicas[2]),'')
  assert.equal(issueFor(replicas[3]),'退出码 12')
  assert.equal(issueFor(replicas[5]),'')
  assert.equal(issueFor(row('dead','dead','Dead')),'已失效')
  assert.equal(issueFor(row('fresh','running','Up 2 seconds (health: starting)')),'')
})

test('筛选异常副本保留原服务计数，不覆盖快照或混淆多副本',()=>{
  const groups = projectServices(replicas)
  const names = options=>projectRows(groups,options).map(entry=>entry.c.name)
  assert.deepEqual(names({state:'issue'}),['api-b','api-c','api-d'])
  assert.deepEqual(names({state:'up',priority:false}),['api-a','api-b'])
  assert.deepEqual(names({service:'api',state:'off',query:'8080'}),['api-c','api-d'])
  assert.deepEqual(names({service:'',state:'all'}),['other'])
  assert.deepEqual(names({query:'UNHEALTHY'}),['api-b'])
  assert.deepEqual(names({query:'退出码'}),['api-c'])
  assert.equal(projectRows(groups,{query:'退出码'})[0].group.running,2)
  assert.equal(groups[0].members[0].name,'api-a')
  assert.equal(replicas[2].name,'batch')
})
