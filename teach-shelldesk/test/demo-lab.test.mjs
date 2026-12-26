import test from 'node:test'
import assert from 'node:assert/strict'
import { demoShell, demos } from '../src/ssh-demo.js'

function session() {
  const events = []
  const output = []
  const terminal = { write: s => output.push(s), writeln: s => output.push(s) }
  const input = demoShell(terminal, demos[0], () => assert.fail(), event => events.push(event))
  const run = command => { input(command); input('\r') }
  return { input, run, events, output }
}

test('only completed demo operations emit milestones', () => {
  const { run, events } = session()
  run('echo cd logs')
  run('cd missing')
  run('pwd')
  run('cat access.log')
  assert.deepEqual(events, [])
  run('cd apps')
  run('cd ~/logs')
  run('pwd')
  run('cat wrong.log')
  run('cat access.log')
  run('cd ..')
  run('cd /home/demo/logs/')
  assert.deepEqual(events, ['left-logs', 'entered-logs', 'verified-path', 'read-log', 'left-logs', 'entered-logs'])
})

test('staging a command never appends to a draft or triggers execution', () => {
  const { input, events, output } = session()
  const stage = text => input(text, { requireEmpty: true })
  input('echo draft')
  assert.equal(stage('cd ~/logs'), false)
  input('\r')
  assert.ok(output.includes('draft'))
  assert.equal(stage('\r'), false)
  assert.equal(stage('cd ~/logs\n'), false)
  assert.equal(stage('cd ~/logs'), true)
  assert.equal(stage('cd ~/logs'), false)
  assert.deepEqual(events, [])
  input('\r')
  assert.deepEqual(events, ['entered-logs'])
})
