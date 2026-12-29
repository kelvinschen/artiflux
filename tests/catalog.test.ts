import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { annotate, confirmResult, feedback } from '../src/app/annotations.ts'
import { workspace } from './support.ts'

test('identical Git commits in separate artifacts cannot share feedback', (t) => {
  const { lib, dir, put, root } = workspace(t)
  put('index.html', 'same')
  const { ref } = lib.deliver(dir)
  const [id] = ref.split('@')
  const other = lib.catalog.register(join(root, 'other'))
  const commit = lib.history.versions(id)[0].commit
  execFileSync('git', ['update-ref', `refs/heads/artifacts/${other.id}`, commit], { env: lib.history.env })
  assert.deepEqual(new Set(lib.list().artifacts.map((a) => a.latest_ref)), new Set([ref, `${other.id}@1`]))
  put('index.html', 'changed')
  const two = lib.deliver(dir)
  assert.deepEqual(new Set(lib.list().artifacts.map((a) => a.latest_ref)), new Set([two.ref, `${other.id}@1`]))
  const note = annotate(lib, { ref, message: 'check' })
  confirmResult(lib, ref, 'index.html', 'decision', true)
  const isolated = feedback(lib, `${other.id}@1`)
  assert.deepEqual(isolated.annotations, [])
  assert.deepEqual(isolated.results, [])
  assert.throws(() => annotate(lib, { ref: `${other.id}@1#${note.id}`, action: 'resolve' }), {
    code: 'NOTE_NOT_FOUND',
  })
})
