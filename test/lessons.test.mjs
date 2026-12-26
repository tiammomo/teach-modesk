import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { byId, courses, tracks, routeFor, trackMinutes } from '../classroom/catalog.mjs'
import { restore, readProgress, report, mergeReport, nextTask } from '../classroom/progress.mjs'

test('每个 Desk 都有唯一的学习路径、可阅读源码和完成条件', async () => {
  const all=courses.map(c=>c.id)
  assert.deepEqual(tracks.flatMap(t=>t.list).sort(),[...all].sort())
  assert.equal(Object.keys(byId).length,all.length)
  for (const course of courses) {
    assert.ok(routeFor(course.id))
    assert.match(course.id,/^[a-z]+$/)
    assert.ok(course.steps.length>=2 && course.goal && course.reason)
    if (!course.live) assert.ok(course.options[course.answer])
    await access(new URL('../teach-'+course.id+'desk/'+course.source,import.meta.url))
  }
  for(const track of tracks) {
    assert.ok(trackMinutes(track)>0)
    assert.equal(nextTask(track,track.list.slice(0,-1)),track.list.at(-1))
    assert.equal(nextTask(track,track.list),track.list[0])
  }
})

test('损坏的存档不会影响打开课程，忽略未知 ID、原型属性和重复项', () => {
  for(const getItem of [()=>'{',()=>{throw Error()}]) assert.deepEqual(readProgress({getItem}),restore())
  assert.deepEqual(restore({done:['api','constructor','__proto__','api',2],stars:'queue',track:'none',theme:[]}),
    {...restore(),done:['api']})
})

test('学习记录只输出课程和收藏标识，跨设备合并保留旧记录', () => {
  const state=restore({theme:'dark',stars:['api'],done:['data'],recent:['dock']})
  const raw=report({...state,done:['data','log','unlisted'],stars:['log'],token:'example',job:'example'})
  assert.deepEqual(JSON.parse(raw),{format:'desk-classroom-1',completed:['data','log'],favorites:['log']})
  mergeReport(state,raw)
  mergeReport(state,raw)
  assert.deepEqual(state,{...restore(),theme:'dark',stars:['api','log'],done:['data','log'],recent:['dock']})
  const previous=structuredClone(state)
  for(const invalid of ['{','null','{}','{"format":"desk-classroom-1","completed":[],"favorites":1}']) {
    assert.throws(()=>mergeReport(state,invalid))
    assert.deepEqual(state,previous)
  }
})
