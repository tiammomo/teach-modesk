import assert from 'node:assert/strict'
import test from 'node:test'
import { extension, transform, shelf } from '../classroom/extensions.mjs'

test('本地扩展只运行有界内置步骤，不接受脚本或外部地址', () => {
  assert.equal(transform(shelf[0], ' aa\r\naa\nbb'), 'aa\nbb')
  assert.equal(transform(shelf[1], 'INFO ok\nERROR bad\n异常'), 'ERROR bad\n异常')
  for (const item of [
    { ...shelf[0], url: 'https://example.invalid' },
    { name: 'ok', steps: ['__proto__'] },
    { name: 'ok', steps: ['eval'] },
    { name: 'ok', steps: Array(9).fill('sort') },
  ]) {
    assert.throws(() => extension(item))
  }
  assert.throws(() => transform(shelf[0], 'x'.repeat(65537)))
})
