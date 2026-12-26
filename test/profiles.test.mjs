import test from 'node:test'
import assert from 'node:assert/strict'
import { sealProfile, unlockProfile, listProfiles, profileKey } from '../packages/web/profiles.mjs'

test('显式加密配置独立加盐、绑定工具和环境，错误口令和篡改不能回填', async () => {
  const secret = 'A long example local phrase'
  const value = { host: 'private.invalid', password: 'temporary-password' }
  const entry = await sealProfile('cache', '订单', '开发', value, secret)
  const other = await sealProfile('cache', '订单', '开发', value, secret)
  assert.notEqual(entry.data, other.data)
  assert.doesNotMatch(JSON.stringify(entry), /temporary-password|private\.invalid|local phrase/)
  assert.deepEqual(await unlockProfile(entry, 'cache', secret), value)
  await assert.rejects(unlockProfile(entry, 'queue', secret))
  await assert.rejects(unlockProfile(entry, 'cache', secret + 'other'))
  await assert.rejects(unlockProfile({ ...entry, env: '生产' }, 'cache', secret))
  await assert.rejects(sealProfile('cache', '订单', '开发', value, 'short'))
  const storage = {
    length: 2,
    key: (n) => (n ? profileKey(entry.id) : profileKey(other.id)),
    getItem: (key) => (key === profileKey(entry.id) ? JSON.stringify(entry) : 'invalid'),
  }
  assert.deepEqual(listProfiles(storage, 'cache'), [entry])
  assert.deepEqual(listProfiles(storage, 'shell'), [])
})
