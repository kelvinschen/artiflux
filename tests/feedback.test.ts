import assert from 'node:assert/strict'
import { test } from 'node:test'
import { annotate, change, complete, confirmResult, feedback } from '../src/app/annotations.ts'
import { workspace } from './support.ts'

test('a reopened older thread is visible by ID, while all feedback stays on its original version', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', '<span id="seat">余 8 张</span>')
  const one = lib.deliver(dir, { name: 'night-review' })
  const [id] = one.ref.split('/v')
  const {
    notes: [seat],
  } = complete(lib, {
    ref: one.url,
    request_id: 'a'.repeat(24),
    notes: [
      {
        message: '余票太暗',
        target: 'index.html',
        positions: [{ type: 'element', quote: '余 8 张', selector: '#seat' }],
      },
    ],
  })
  const rules = annotate(lib, { ref: one.ref, message: '什么时候能候补？' })
  annotate(lib, { ref: rules.note_ref, message: '售罄后开放候补。' })
  annotate(lib, { ref: rules.url, action: 'resolve' })
  assert.throws(() => annotate(lib, { ref: rules.note_ref, action: 'resolve' }), { code: 'CONFLICT' })
  assert.equal(annotate(lib, { ref: rules.note_ref, message: '已核对' }).status, 'resolved')
  put('style.css', 'body{color:#eee}')
  const two = lib.deliver(dir)
  const payload = { sampleId: 'night-028', decision: 'revise', fontSizePx: 15 }
  confirmResult(lib, two.ref, 'index.html', 'visual_review', payload)
  confirmResult(lib, two.ref, 'index.html', 'visual_review', { decision: 'accept' })
  annotate(lib, { ref: seat, action: 'resolve', message: `见 ${two.ref}` }, 'codex')
  assert.deepEqual(feedback(lib, id).annotations, [])
  assert.deepEqual(
    feedback(lib, id).results?.map((r) => r.payload),
    [{ decision: 'accept' }],
  )
  annotate(lib, { ref: `${lib.origin}/a/${seat}`, action: 'reopen', message: '低亮度下仍然偏暗' }, 'web')

  const pending = feedback(lib, id)
  assert.equal(pending.annotations.length, 1)
  assert.equal(pending.annotations[0].note_ref, seat)
  assert.equal(pending.annotations[0].ref, one.ref)
  assert.deepEqual(pending.annotations[0].positions, [{ type: 'element', quote: '余 8 张', selector: '#seat' }])
  assert.equal(pending.annotations[0].status, 'open')
  assert.deepEqual(feedback(lib, `${lib.origin}/a/${seat}`).annotations, pending.annotations)
  assert.deepEqual(
    feedback(lib, seat).annotations[0].replies.map((r) => [r.action, r.text, r.author]),
    [
      ['resolve', `见 ${two.ref}`, 'codex'],
      ['reopen', '低亮度下仍然偏暗', 'web'],
    ],
  )
  assert.deepEqual(
    feedback(lib, `${one.url}?file=index.html`).annotations.map((n) => n.status),
    ['open', 'resolved'],
  )
  assert.deepEqual(feedback(lib, one.ref).results, [])
  assert.deepEqual(feedback(lib, two.ref).annotations, [])
  assert.deepEqual(feedback(lib, two.ref, 'index.html').results?.[0].payload, { decision: 'accept' })
  assert.deepEqual(feedback(lib, two.ref, 'style.css').results, [])
})

test('file filters include ranges, line filters match intersections, literal paths take priority', async (t) => {
  const { desk, lib, put, dir } = workspace(t)
  put('notes.md', 'one\r\ntwo\r\nthree\r\nfour\r\n')
  put('notes.md:2', 'literal path')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const note = (target: string) => annotate(lib, { ref, target, message: target })
  note('notes.md')
  const lines = note('notes.md:1-3')
  note('notes.md:4')
  note('notes.md:2')
  assert.equal(feedback(lib, ref, 'notes.md').annotations.length, 3)
  assert.equal(feedback(lib, ref, 'notes.md:3-4').annotations.length, 2)
  const literal = feedback(lib, ref, 'notes.md:2').annotations[0]
  assert.equal(literal.target, 'notes.md:2')
  assert.deepEqual(literal.positions, [])
  assert.equal((await desk.show(literal.note_ref, [])).files![0].path, 'notes.md:2')
  assert.equal((await desk.show(lines.note_ref, [])).files![0].path, 'notes.md')
  assert.equal((await desk.show(lines.url, [])).files![0].path, 'notes.md')
  const [saved] = feedback(lib, lines.note_ref).annotations
  assert.equal(saved.target, 'notes.md')
  assert.deepEqual(saved.positions, [{ type: 'source', line: 1, end_line: 3, quote: 'one\ntwo\nthree' }])
  // A copied link names its file, so a note written through it stays on that file.
  const linked = annotate(lib, {
    ref: `${lib.origin}/a/${ref}?file=notes.md`,
    message: 'linked',
  })
  assert.equal(feedback(lib, linked.note_ref).annotations[0].target, 'notes.md')
  assert.throws(() => note('notes.md:5'), { code: 'INVALID_RANGE' })
  assert.throws(() => note('notes.md:4-2'), { code: 'INVALID_RANGE' })
  assert.throws(() => note('missing.md'), { code: 'FILE_NOT_FOUND' })
})

test('writes require a fixed version, a valid target and the requested thread', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'ok')
  const { ref, url } = lib.deliver(dir, { name: 'night-review' })
  const [id] = ref.split('/v')
  assert.throws(() => annotate(lib, { ref: id, message: 'x' }), { code: 'VERSION_REQUIRED' })
  assert.throws(() => annotate(lib, { ref, message: '  ' }), { code: 'EMPTY_MESSAGE' })
  assert.throws(() => annotate(lib, { ref, action: 'resolve' }), { code: 'NOTE_REQUIRED' })
  assert.throws(() => annotate(lib, { ref: 'night-review/note@93', action: 'resolve' }), {
    code: 'NOTE_NOT_FOUND',
  })
  assert.throws(() => feedback(lib, id, 'index.html'), { code: 'VERSION_REQUIRED' })
  assert.throws(() => feedback(lib, url.replace('4317', '8080')), { code: 'INVALID_REF' })
  assert.throws(() => confirmResult(lib, id, 'index.html', 'review', {}), { code: 'VERSION_REQUIRED' })
  assert.throws(() => confirmResult(lib, ref, 'elsewhere', 'review', {}), { code: 'FILE_NOT_FOUND' })
  assert.deepEqual(feedback(lib, ref).annotations, [])
})

test('every kind of feedback changes the stamp an open review window watches', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'one')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const [id] = ref.split('/v')
  const seen = new Set([lib.catalog.stamp(lib.catalog.find(id).id)])
  const step = (write: () => unknown) => {
    const before = seen.size
    write()
    assert.equal(seen.add(lib.catalog.stamp(lib.catalog.find(id).id)).size, before + 1)
  }
  let note = ''
  step(() => {
    note = complete(lib, { ref, request_id: 'a'.repeat(24), notes: [{ message: 'note' }] }).notes[0]
  })
  step(() => confirmResult(lib, ref, 'index.html', 'choice', 1))
  step(() => change(lib, note, null))
})

test('the review window cannot rewrite what an agent said', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'one')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const note = annotate(lib, { ref, message: 'from an agent' }, 'codex')
  assert.throws(() => change(lib, note.note_ref, 'rewritten'), { code: 'DENIED' })
  assert.throws(() => change(lib, note.note_ref, null), { code: 'DENIED' })
})
