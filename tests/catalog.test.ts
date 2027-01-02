import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { annotate, feedback, submitResult } from '../src/app/annotations.ts'
import { Library } from '../src/app/library.ts'
import { Content } from '../src/server/content.ts'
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
  submitResult(lib, ref, 'index.html', 'decision', true)
  const isolated = feedback(lib, other.name)
  assert.deepEqual(isolated.annotations, [])
  assert.deepEqual(isolated.results, [])
  assert.throws(() => annotate(lib, { ref: `${other.id}/note@${note.id}`, action: 'resolve' }), {
    code: 'NOTE_NOT_FOUND',
  })
})
const day = 86400000

test('a trashed delivery keeps its identity and drafts, closes all review paths, and restores its history', async (t) => {
  const { lib, desk, dir, put, root } = workspace(t)
  put('index.html', 'first')
  const draft = lib.preview(dir)
  const first = lib.deliver(dir, { name: 'report' })
  const page = put('index.html', 'second')
  const second = lib.deliver(dir)
  const note = annotate(lib, { ref: first.ref, message: 'one' })
  submitResult(lib, second.ref, 'index.html', 'stars', 5)
  const content = new Content(lib)
  t.after(() => content.close())
  const keys = [first.ref, second.ref, `draft:${draft.id}`, 'draft:report'].map(
    (ref) => content.view(ref).content.split('/')[2],
  )
  for (const key of keys) await content.file(key, 'index.html')
  put('index.html', 'unsaved')
  const clock = Date.now()
  let now = clock
  t.mock.method(Date, 'now', () => now)
  const item = await desk.trash(first.url, false)
  assert.equal(item.deleted, clock)
  assert.deepEqual(lib.list().artifacts, [])
  assert.equal(lib.list('report', { trash: true }).artifacts[0].id, first.id)
  assert.equal(lib.history.versions(first.id).length, 2)
  for (const key of keys) await assert.rejects(content.file(key, 'index.html'), { code: 'NOT_FOUND' })
  for (const ref of ['report', first.ref, second.ref, note.note_ref]) {
    await assert.rejects(desk.show(ref, []), { code: 'NOT_FOUND' })
    assert.throws(() => feedback(lib, ref), { code: 'NOT_FOUND' })
  }
  assert.throws(() => submitResult(lib, first.ref, 'index.html', 'stars', 1), { code: 'NOT_FOUND' })
  assert.throws(() => annotate(lib, { ref: note.note_ref, message: 'answer' }), { code: 'NOT_FOUND' })
  assert.throws(() => lib.deliver(dir), { code: 'NOT_FOUND' })
  assert.throws(() => lib.preview(dir), { code: 'NOT_FOUND' })
  const next = put('other/index.html', 'other')
  assert.ok(existsSync(next))
  assert.throws(() => lib.deliver(join(dir, 'other'), { name: 'report' }), { code: 'NAME_TAKEN' })
  now += 29 * day
  assert.equal((await desk.trash(first.id, false)).deleted, clock)
  const another = new Library({ home: lib.home, origin: lib.origin })
  try {
    another.catalog.trash(first.id, true)
    now += day
    lib.clean()
    assert.equal((await desk.show(first.url, [])).ref, second.ref)
    assert.equal(feedback(lib, note.note_ref).annotations[0].text, 'one')
    assert.equal(feedback(lib, 'report').results![0].payload, 5)
    assert.equal(String(await content.file(keys[0], 'index.html')), 'first')
    assert.equal(readFileSync(page, 'utf8'), 'unsaved')
    await desk.trash(first.id, false)
    now += 30 * day
    assert.throws(() => another.catalog.trash(first.id, true), { code: 'NOT_FOUND' })
    lib.clean()
    assert.equal(another.history.head(first.id), '')
    assert.equal(another.catalog.known('report'), undefined)
    assert.deepEqual(another.catalog.notes(first.id), [])
    assert.deepEqual(another.catalog.results(first.id), [])
    assert.ok(existsSync(root))
    assert.equal(readFileSync(page, 'utf8'), 'unsaved')
    assert.notEqual(lib.deliver(dir, { name: 'report' }).id, first.id)
  } finally {
    another.close()
  }
})

test('cache collection keeps recently requested originals and recreates older copies without touching edits', async (t) => {
  const { lib, desk, dir, put } = workspace(t)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const original = put('attachment.bin', Buffer.alloc(1024 * 512, 6))
  const shots = []
  for (let i = 1; i <= 3; i++) {
    put('index.md', `v${i}`)
    const { ref } = lib.deliver(dir, i === 1 ? { name: 'report' } : {})
    shots.push((await desk.show(ref, ['attachment.bin'])).files![0].snapshot_file)
  }
  put('attachment.bin', 'edited')
  now += 6 * day
  await desk.show('report/v2', ['index.md'])
  now += 2 * day
  lib.clean()
  assert.deepEqual(
    shots.map((path) => existsSync(path)),
    [false, true, false],
  )
  for (const v of [1, 2, 3]) {
    const show = await desk.show(`report/v${v}`, ['index.md', 'attachment.bin'])
    assert.equal(readFileSync(show.files![0].snapshot_file, 'utf8'), `v${v}`)
    assert.deepEqual(readFileSync(show.files![1].snapshot_file), Buffer.alloc(1024 * 512, 6))
  }
  assert.equal(readFileSync(original, 'utf8'), 'edited')
})
