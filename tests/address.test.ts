import assert from 'node:assert/strict'
import { test } from 'node:test'
import { serviceHost } from '../src/app/library.ts'

test('the library stays on this machine unless one of its own addresses is chosen', () => {
  assert.equal(serviceHost(), '127.0.0.1')
  assert.equal(serviceHost('::1'), '::1')
  for (const host of ['0.0.0.0', '::', '203.0.113.9', 'example.com']) {
    assert.throws(() => serviceHost(host), { code: 'INVALID_HOST' })
  }
})
