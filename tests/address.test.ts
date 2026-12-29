import assert from 'node:assert/strict'
import { test } from 'node:test'
import { serviceHost } from '../src/app/library.ts'

const local = ['127.0.0.1', '10.2.3.4', '203.0.113.1', 'fd00::2']
const ssh = { SSH_CONNECTION: '192.168.3.2 53423 10.2.3.4 22' }

test('SSH uses the private address of the server and honors explicit overrides', () => {
  assert.equal(serviceHost(ssh, local), '10.2.3.4')
  assert.equal(serviceHost({ ...ssh, ARTIFLUX_HOST: '127.0.0.1' }, local), '127.0.0.1')
  assert.equal(serviceHost({ ARTIFLUX_HOST: '10.2.3.4' }, local), '10.2.3.4')
  assert.equal(serviceHost({ SSH_CONNECTION: 'fd00::4 52962 fd00::2 22' }, local), 'fd00::2')
})

test('direct launch, stale SSH state and public SSH bindings do not auto-expose the library', () => {
  assert.equal(serviceHost({}, local), '127.0.0.1')
  assert.equal(serviceHost(ssh, ['127.0.0.1']), '127.0.0.1')
  assert.equal(serviceHost({ SSH_CONNECTION: '10.2.3.4 51515 203.0.113.1 22' }, local), '127.0.0.1')
  for (const host of ['0.0.0.0', '::', '192.168.3.2']) {
    assert.throws(() => serviceHost({ ARTIFLUX_HOST: host }, local), { code: 'INVALID_HOST' })
  }
})
