import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  annotate,
  change,
  complete,
  feedback,
  resolved,
  reviewFeedback,
  submitResult,
} from '../src/app/annotations.ts'
import { Content } from '../src/server/content.ts'
import { uid } from '../src/storage/catalog.ts'
import { workspace } from './support.ts'

test('the resolved list covers all matching versions and files, with or without a comment', (t) => {
  const { lib, put, dir } = workspace(t)
  const name = 'night-review'
  put('other.md', 'other')
  const content = new Content(lib)
  t.after(() => content.close())
  const deferred: string[] = []
  for (let i = 1; i <= 14; i++) {
    put('terms.md', String(i))
    put('artiflux.json', JSON.stringify({ views: [{ title: `Terms ${i}`, path: 'terms.md' }] }))
    const { ref } = lib.deliver(dir, i === 1 ? { name } : {})
    const batch = complete(lib, {
      ref,
      request_id: uid(),
      notes: Array.from({ length: i <= 12 ? 10 : 4 }, (_, j) => ({
        target: j === 1 ? 'other.md' : 'terms.md:1',
        message: `v${i} question ${j}`,
      })),
    })
    for (const [j, note] of batch.notes.entries()) {
      if ((i === 3 || i === 6) && j === 0) deferred.push(note)
      else annotate(lib, { ref: note, action: 'resolve', message: j === 2 ? undefined : 'answer' }, 'agent')
    }
  }
  const current = content.view(name)
  const before = reviewFeedback(lib, current, { author: 'web' })
  assert.deepEqual(
    before.pending.map((note) => note.title),
    ['Terms 6', 'Terms 3'],
  )
  assert.equal(before.scope, name)
  const [late, silent] = deferred
  annotate(lib, { ref: late, message: 'initial explanation' }, 'alex')
  annotate(lib, { ref: late, message: 'final answer' }, 'codex')
  annotate(lib, { ref: late, action: 'resolve' }, 'codex')
  annotate(lib, { ref: silent, action: 'resolve' }, 'codex')
  const head = reviewFeedback(lib, current, { after: before.feedback, author: 'web' })
  assert.equal(head.pending.length, 0)
  assert.deepEqual(
    head.arrivals.map((r) => r.author),
    ['alex', 'codex', 'codex', 'codex'],
  )
  assert.deepEqual(reviewFeedback(lib, current, { after: head.feedback, author: 'web' }).arrivals, [])
  const past = reviewFeedback(lib, content.view(`${name}/v6`), { after: before.feedback, author: 'web' })
  assert.equal(past.scope, `${name}/v6`)
  assert.deepEqual(past.arrivals, [
    { id: silent.split('@')[1], target: 'terms.md', author: 'codex', written: false },
  ])
  const history = resolved(lib, head.scope)
  assert.equal(history.length, 128)
  assert.equal(new Set(history.map((n) => n.id)).size, 128)
  assert.deepEqual(
    history.slice(0, 3).map((n) => [n.ref, n.resolver, n.comment]),
    [
      [`${name}/v6`, 'codex', undefined],
      [`${name}/v3`, 'codex', undefined],
      [`${name}/v14`, 'agent', 'answer'],
    ],
  )
  assert.equal(history[1].resolved_at, feedback(lib, late).annotations[0].replies.at(-1)?.created_at)
  assert.equal(history[0].title, 'Terms 6')
  const other = history.filter((n) => n.target === 'other.md')
  assert.equal(other.length, 14)
  assert.ok(other.every((n) => !n.title))
  const version = resolved(lib, past.scope)
  assert.equal(version.length, 10)
  assert.ok(version.every((n) => n.ref === past.scope))
  assert.ok(version.some((n) => n.question === 'v6 question 0' && !n.comment))
})

test('only resolving again moves a closed note to the top and replaces its resolution comment', (t) => {
  const { lib, put, dir } = workspace(t)
  put('terms.md', 'terms')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const a = annotate(lib, { ref, message: 'first' })
  const b = annotate(lib, { ref, message: 'second' })
  const list = () => resolved(lib, ref).map((r) => [r.id, r.resolver, r.comment])
  t.mock.method(Date, 'now', () => 1800000000000)
  annotate(lib, { ref: a.note_ref, action: 'resolve', message: 'done' }, 'sam')
  annotate(lib, { ref: b.note_ref, action: 'resolve' }, 'lee')
  annotate(lib, { ref: a.note_ref, message: 'extra context' }, 'pat')
  assert.deepEqual(list(), [
    [b.id, 'lee', undefined],
    [a.id, 'sam', 'done'],
  ])
  annotate(lib, { ref: a.note_ref, action: 'reopen', message: 'check again' }, 'web')
  assert.deepEqual(list(), [[b.id, 'lee', undefined]])
  annotate(lib, { ref: a.note_ref, action: 'resolve' }, 'pat')
  assert.deepEqual(list(), [
    [a.id, 'pat', undefined],
    [b.id, 'lee', undefined],
  ])
})

test('a reopened older thread is visible by ID, while all feedback stays on its original version', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', '<span id="seat">余 8 张</span>')
  const one = lib.deliver(dir, { name: 'night-review' })
  const [id] = one.ref.split('/v')
  const {
    notes: [seat],
  } = complete(lib, {
    ref: `${one.url}/v1`,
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
  submitResult(lib, two.ref, 'index.html', 'visual_review', payload)
  submitResult(lib, two.ref, 'index.html', 'visual_review', { decision: 'accept' })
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
    feedback(lib, `${one.url}/v1?file=index.html`).annotations.map((n) => n.status),
    ['open', 'resolved'],
  )
  assert.equal(feedback(lib, one.ref).results, undefined)
  assert.deepEqual(feedback(lib, two.ref).annotations, [])
  assert.equal(feedback(lib, id).results?.[0].ref, two.ref)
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

test('image-only Markdown source ranges identify the original, keeping mixed and missing references as text', async (t) => {
  const { desk, lib, put, dir } = workspace(t)
  const lines = [
    '[![封面][ticket]](../index.html)',
    '',
    '预览 ![车票](../img/ticket.svg)',
    '',
    '![未交付](../missing.png)',
    '',
    '![站外](https://example.org/cover.svg)',
    '',
    '```md',
    '![代码](../img/ticket.svg)',
    '```',
    '',
    '[ticket]: ../img/ticket.svg?dark#front',
  ]
  const file = 'docs/review.md'
  put(file, lines.join('\n'))
  put('img/ticket.svg', '<svg/>')
  put('index.html', 'ok')
  const { ref, id } = lib.deliver(dir, { name: 'rail' })
  const [first] = [1, 3, 5, 7, 10].map((line) =>
    annotate(lib, { ref, target: `${file}:${line}`, message: 'review' }),
  )
  const [image, ...rest] = feedback(lib, ref).annotations
  assert.equal(image.target, file)
  assert.deepEqual(image.positions, [
    { type: 'markdown_image', image: 'img/ticket.svg', alt: '封面', line: 1, end_line: 1, column: 2 },
  ])
  assert.deepEqual(
    rest.map((note) => note.positions[0].type),
    Array(4).fill('source'),
  )
  assert.deepEqual(
    (await desk.show(first.note_ref, [])).files?.map((f) => f.path),
    [file, 'img/ticket.svg'],
  )
  assert.deepEqual(
    (await desk.show(first.note_ref, [file])).files?.map((f) => f.path),
    [file],
  )
  complete(lib, { ref, request_id: uid(), notes: [{ target: `${file}:1`, message: 'cover' }] })
  const [input] = lib.catalog.inputs(id, 0).inputs
  assert.ok(input.type === 'note')
  assert.deepEqual(input.notes[0].positions, image.positions)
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
  assert.throws(() => submitResult(lib, id, 'index.html', 'review', {}), { code: 'VERSION_REQUIRED' })
  assert.throws(() => submitResult(lib, ref, 'elsewhere', 'review', {}), { code: 'FILE_NOT_FOUND' })
  assert.deepEqual(feedback(lib, ref).annotations, [])
})

test('only changes to discussions advance the review window stamp', (t) => {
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
    note = complete(lib, { ref, request_id: 'a'.repeat(24), notes: [{ target: 'index.html', message: 'note' }] })
      .notes[0]
  })
  const stamp = lib.catalog.stamp(lib.catalog.find(id).id)
  submitResult(lib, ref, 'index.html', 'choice', 1)
  assert.equal(lib.catalog.stamp(lib.catalog.find(id).id), stamp)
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
