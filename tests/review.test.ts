import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { annotate, change, complete, feedback, submitResult } from '../src/app/annotations.ts'
import { discussion, notice } from '../src/cli/feedback.ts'
import { workspace } from './support.ts'

test('history only reads fixed deliveries and preserves the exact explanation', (t) => {
  const { dir, lib, put } = workspace(t)
  put('index.html', '<h1>Seat</h1>')
  const first = lib.deliver(dir, { name: 'night-review' })
  assert.equal(first.message, '')
  put('index.html', '<h1>Seat ¥8</h1>')
  const message = 'Show total fare change\nTry two passengers.\nCheck the last train.'
  const second = lib.deliver(dir, { message })
  assert.deepEqual(lib.deliver(dir, { message: 'ignored' }), { ...second, created: false })
  assert.equal(lib.list().artifacts[0].message, 'Show total fare change')
  rmSync(dir, { recursive: true })
  assert.deepEqual(
    lib.menu(first.id).versions.map((v) => v.message),
    ['', message],
  )
})

test('the server quotes original source lines and filters on any selected position', (t) => {
  const { dir, lib, put } = workspace(t)
  put('sample.md', 'alpha\r\nbeta\r\ngamma\r\ndelta')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const source = (line: number) => ({ type: 'source' as const, line, end_line: line, quote: 'stale client text' })
  const submit = (positions: ReturnType<typeof source>[]) =>
    complete(lib, {
      ref,
      request_id: 'b'.repeat(24),
      notes: [{ message: 'contrast', target: 'sample.md', positions }],
    })
  const {
    notes: [saved],
  } = submit([source(2), source(4)])
  const {
    annotations: [note],
  } = feedback(lib, saved)
  assert.deepEqual(
    note.positions.map((p) => 'quote' in p && p.quote),
    ['beta', 'delta'],
  )
  assert.equal(feedback(lib, ref, 'sample.md:4').annotations.length, 1)
  assert.equal(feedback(lib, ref, 'sample.md:3').annotations.length, 0)
  assert.throws(() => submit([source(5)]), { code: 'INVALID_RANGE' })
  assert.throws(() => annotate(lib, { ref: saved, message: 'reply', target: 'sample.md' }), {
    code: 'INVALID_TARGET',
  })
})

test('repeated creates, replies and page results survive lost receipts and withdrawals preserve the discussion', (t) => {
  const { dir, lib, put } = workspace(t)
  put('index.html', 'page')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const request_id = 'a'.repeat(24)
  const input = { ref, notes: [{ target: 'index.html', message: 'one' }], request_id }
  const receipt = complete(lib, input)
  assert.deepEqual(complete(lib, input), receipt)
  const [note] = receipt.notes
  change(lib, note, 'changed')
  const reply = { ref: note, message: 'answer', request_id: 'b'.repeat(24) }
  annotate(lib, reply)
  annotate(lib, reply)
  assert.throws(() => change(lib, note, 'lost edit'), { code: 'CONFLICT' })
  change(lib, note, null)
  const [remaining] = feedback(lib, ref).annotations
  assert.equal(remaining.text, '')
  assert.equal(remaining.status, 'resolved')
  assert.deepEqual(
    remaining.replies.map((r) => [r.action, r.text]),
    [['reply', 'answer']],
  )
  for (let i = 0; i < 2; i++) submitResult(lib, ref, 'index.html', 'size', { px: 14 }, request_id)
  assert.equal(feedback(lib, 'night-review').results?.length, 1)
})

test('a screenshot survives cache eviction and disappears from review when its note is deleted', async (t) => {
  const { desk, dir, lib, put, home } = workspace(t)
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  put('slide.png', image)
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const input = {
    ref,
    target: 'slide.png',
    request_id: 'd'.repeat(24),
    positions: [{ type: 'region' as const, rect: { x: 0, y: 0, width: 1, height: 1 } }],
    message: 'color',
  }
  const submit = (image: Buffer) =>
    complete(lib, {
      ref,
      request_id: input.request_id,
      notes: [{ ...input, png: `data:image/png;base64,${image.toString('base64')}` }],
    })
  assert.throws(() => submit(Buffer.from('hello')), { code: 'INVALID_IMAGE' })
  const ready = Promise.withResolvers<void>()
  const next = desk.watch(ref, { once: true, timeout: 5 }, ready.resolve).next()
  await ready.promise
  const saved = submit(image)
  assert.deepEqual(submit(image), saved)
  assert.throws(() => submit(Buffer.concat([image, Buffer.from('extra')])), { code: 'CONFLICT' })
  const [note] = feedback(lib, saved.notes[0]).annotations
  assert.equal(note.screenshot_file, undefined)
  const { value: event } = await next
  assert.ok(event?.type === 'note')
  const path = event.notes[0].screenshot_file!
  assert.deepEqual(readFileSync(path), image)
  const list = await desk.feedback('night-review')
  assert.equal(list.annotations[0].screenshot_file, path)
  assert.ok(!existsSync(join(home, 'cache', 'snapshots')))
  for (const output of [notice(event), discussion(list)]) assert.ok(output.includes(`  PNG 1×1  ${path}`))
  assert.equal((await desk.show(note.note_ref, [])).screenshot_file, path)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  now += 8 * 86400000
  lib.clean()
  assert.ok(!existsSync(path))
  assert.ok(existsSync(join(home, 'cache')))
  assert.deepEqual(readFileSync((await desk.show(note.note_ref, [])).screenshot_file!), image)
  change(lib, note.note_ref, null)
  assert.throws(() => lib.catalog.screenshot(lib.catalog.find('night-review').id, note.id), {
    code: 'IMAGE_NOT_FOUND',
  })
  assert.throws(() => feedback(lib, note.note_ref), { code: 'NOTE_NOT_FOUND' })
})

test('an idempotency key protects one write, never a different action or value', (t) => {
  const { dir, lib, put } = workspace(t)
  put('one.html', 'one')
  put('two.html', 'two')
  put('artiflux.json', JSON.stringify({ views: [{ title: 'First', path: 'one.html' }] }))
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const request_id = 'c'.repeat(24)
  const note = annotate(lib, { ref, message: 'note' })
  const reply = { ref: note.note_ref, request_id, message: 'reply' }
  const files = t.mock.method(lib.history, 'files')
  annotate(lib, reply)
  assert.throws(() => annotate(lib, { ...reply, action: 'resolve' }), { code: 'CONFLICT' })
  assert.throws(() => annotate(lib, { ...reply, message: 'different' }), { code: 'CONFLICT' })
  assert.equal(files.mock.calls.length, 0)
  assert.deepEqual(
    feedback(lib, ref).annotations[0].replies.map((r) => [r.action, r.text]),
    [['reply', 'reply']],
  )
  const save = (file: string, payload: unknown) => submitResult(lib, ref, file, 'choice', payload, request_id)
  save('one.html', { stars: 1, mode: 'dark' })
  save('one.html', { mode: 'dark', stars: 1 })
  assert.throws(() => save('one.html', { stars: 5 }), { code: 'CONFLICT' })
  assert.throws(() => save('two.html', { stars: 1, mode: 'dark' }), { code: 'CONFLICT' })
  assert.equal(feedback(lib, 'night-review').results?.length, 1)
})
