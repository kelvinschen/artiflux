import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { annotate, confirmResult, feedback } from '../src/app/annotations.ts'
import { workspace } from './support.ts'

test('identical Git commits in separate artifacts cannot share feedback', (t) => {
  const { lib, dir, put } = workspace(t)
  put('index.html', 'same')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const [id] = ref.split('/v')
  const other = { id: `af_${'b'.repeat(24)}`, name: 'second', title: null }
  const commit = lib.history.versions(lib.catalog.find(id).id)[0].commit
  lib.catalog.delivered(other, null, commit, () => {})
  execFileSync('git', ['update-ref', `refs/heads/artifacts/${other.id}`, commit], { env: lib.history.env })
  assert.deepEqual(new Set(lib.list().artifacts.map((a) => a.latest_ref)), new Set([ref, `${other.name}/v1`]))
  put('index.html', 'changed')
  const two = lib.deliver(dir)
  assert.deepEqual(new Set(lib.list().artifacts.map((a) => a.latest_ref)), new Set([two.ref, `${other.name}/v1`]))
  const note = annotate(lib, { ref, message: 'check' })
  confirmResult(lib, ref, 'index.html', 'decision', true)
  const isolated = feedback(lib, `${other.name}/v1`)
  assert.deepEqual(isolated.annotations, [])
  assert.deepEqual(isolated.results, [])
  assert.throws(() => annotate(lib, { ref: `${other.id}/note@${note.id}`, action: 'resolve' }), {
    code: 'NOTE_NOT_FOUND',
  })
})
