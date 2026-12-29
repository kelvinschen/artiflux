import assert from 'node:assert/strict'
import { test } from 'node:test'
import { annotate, change, confirmResult, feedback, review } from '../src/app/annotations.ts'
import { Desk } from '../src/app/desk.ts'
import { workspace } from './support.ts'

test('a reopened older thread is visible by ID, while all feedback stays on its original version', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', '<span id="seat">余 8 张</span>')
  const one = lib.deliver(dir)
  const [id] = one.ref.split('@')
  const seat = annotate(lib, {
    ref: one.url,
    message: '余票太暗',
    target: 'index.html',
    positions: [{ type: 'element', quote: '余 8 张', selector: '#seat' }],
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
  annotate(lib, { ref: seat.note_ref, action: 'resolve', message: `见 ${two.ref}` }, undefined, 'codex')
  assert.deepEqual(feedback(lib, id).annotations, [])
  assert.deepEqual(
    feedback(lib, id).results?.map((r) => r.payload),
    [{ decision: 'accept' }],
  )
  annotate(lib, { ref: seat.url, action: 'reopen', message: '低亮度下仍然偏暗' })

  const pending = feedback(lib, id)
  assert.equal(pending.annotations.length, 1)
  assert.equal(pending.annotations[0].note_ref, seat.note_ref)
  assert.equal(pending.annotations[0].ref, one.ref)
  assert.deepEqual(pending.annotations[0].positions, [{ type: 'element', quote: '余 8 张', selector: '#seat' }])
  assert.equal(pending.annotations[0].status, 'open')
  assert.deepEqual(feedback(lib, seat.url).annotations, pending.annotations)
  assert.deepEqual(
    feedback(lib, seat.note_ref).annotations[0].replies.map((r) => [r.action, r.text, r.author]),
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
  const { lib, put, dir } = workspace(t)
  put('notes.md', 'one\r\ntwo\r\nthree\r\nfour\r\n')
  put('notes.md:2', 'literal path')
  const { ref } = lib.deliver(dir)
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
  assert.equal((await lib.show(literal.note_ref, [])).files![0].path, 'notes.md:2')
  assert.equal((await lib.show(lines.note_ref, [])).files![0].path, 'notes.md')
  assert.equal((await lib.show(lines.url, [])).files![0].path, 'notes.md')
  const [saved] = feedback(lib, lines.note_ref).annotations
  assert.equal(saved.target, 'notes.md')
  assert.deepEqual(saved.positions, [{ type: 'source', line: 1, end_line: 3, quote: 'one\ntwo\nthree' }])
  // A copied link names its file, so a note written through it stays on that file.
  const linked = annotate(lib, {
    ref: `${lib.origin}/a/${ref.replace('@', '/')}?file=notes.md`,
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
  const { ref, url } = lib.deliver(dir)
  const [id] = ref.split('@')
  assert.throws(() => annotate(lib, { ref: id, message: 'x' }), { code: 'VERSION_REQUIRED' })
  assert.throws(() => annotate(lib, { ref, message: '  ' }), { code: 'EMPTY_MESSAGE' })
  assert.throws(() => annotate(lib, { ref, action: 'resolve' }), { code: 'NOTE_REQUIRED' })
  assert.throws(() => annotate(lib, { ref: `${ref}#missing`, action: 'resolve' }), { code: 'NOTE_NOT_FOUND' })
  assert.throws(() => feedback(lib, id, 'index.html'), { code: 'VERSION_REQUIRED' })
  assert.throws(() => feedback(lib, url.replace('4317', '8080')), { code: 'INVALID_REF' })
  assert.throws(() => confirmResult(lib, id, 'index.html', 'review', {}), { code: 'VERSION_REQUIRED' })
  assert.throws(() => confirmResult(lib, ref, 'elsewhere', 'review', {}), { code: 'FILE_NOT_FOUND' })
  assert.deepEqual(feedback(lib, ref).annotations, [])
})

test('a conclusion covers one delivery, wakes a waiting agent and never closes open notes', async (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'one')
  const one = lib.deliver(dir)
  const [id] = one.ref.split('@')
  annotate(lib, { ref: one.ref, message: '还没处理' })
  const desk = new Desk(lib, 'codex')
  const early = await desk.wait(id, 0.01)
  assert.equal(early.review, undefined)
  const waiting = desk.wait(id, 20)
  const request_id = 'e'.repeat(24)
  const input = { ref: one.ref, verdict: 'changes_requested' as const, message: '夜间仍偏暗', request_id }
  review(lib, input)
  review(lib, input)
  assert.throws(() => review(lib, { ...input, verdict: 'approved' }), { code: 'CONFLICT' })
  const { review: saved, annotations } = await waiting
  assert.equal(saved?.verdict, 'changes_requested')
  assert.equal(saved?.message, '夜间仍偏暗')
  assert.equal(saved?.author, 'web')
  assert.equal(annotations.length, 1)
  put('index.html', 'two')
  const two = lib.deliver(dir)
  assert.equal(feedback(lib, id).review, undefined)
  assert.equal(feedback(lib, one.ref).review?.verdict, 'changes_requested')
  review(lib, { ref: two.ref, verdict: 'approved' }, 'codex')
  const [listed] = lib.list(id).artifacts
  assert.equal(listed.review?.author, 'codex')
  assert.equal(listed.open_annotations, 1)
  assert.throws(() => review(lib, { ref: id, verdict: 'approved' }), { code: 'VERSION_REQUIRED' })
})

test('every kind of feedback changes the stamp an open review window watches', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'one')
  const { ref } = lib.deliver(dir)
  const [id] = ref.split('@')
  const seen = new Set([lib.catalog.stamp(id)])
  const step = (write: () => unknown) => {
    const before = seen.size
    write()
    assert.equal(seen.add(lib.catalog.stamp(id)).size, before + 1)
  }
  let note = ''
  step(() => {
    note = annotate(lib, { ref, message: 'note' }).note_ref
  })
  step(() => confirmResult(lib, ref, 'index.html', 'choice', 1))
  step(() => review(lib, { ref, verdict: 'approved' }))
  step(() => change(lib, note, null))
})

test('the review window cannot rewrite what an agent said', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'one')
  const { ref } = lib.deliver(dir)
  const note = annotate(lib, { ref, message: 'from an agent' }, undefined, 'codex')
  assert.throws(() => change(lib, note.note_ref, 'rewritten'), { code: 'DENIED' })
  assert.throws(() => change(lib, note.note_ref, null), { code: 'DENIED' })
})
