import assert from 'node:assert/strict'
import { readFileSync, rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { annotate, change, confirmResult, feedback } from '../src/app/annotations.ts'
import { workspace } from './support.ts'

test('menu checks content, not just stamps, and lists removal and re-addition from Git', async (t) => {
  const { dir, lib, put } = workspace(t)
  put('index.html', '<img src="img/item.txt">')
  put('img/item.txt', '12')
  const first = lib.deliver(dir, 'Initial', 'img/item.txt')
  const id = first.ref.split('@')[0]
  assert.equal(new URL(first.url).searchParams.get('file'), 'img/item.txt')
  assert.equal(lib.deliver(dir, undefined, 'index.html').created, false)
  assert.equal((await lib.menu(id)).draft, false)
  put('img/item.txt', '34')
  assert.equal((await lib.menu(id)).draft, true)
  put('img/item.txt', '12')
  assert.equal((await lib.menu(id)).draft, false)
  put('img/item.txt', '56')
  lib.deliver(dir)
  unlinkSync(join(dir, 'img/item.txt'))
  assert.throws(() => lib.deliver(dir, 'bad', 'img/item.txt'), { code: 'FILE_NOT_FOUND' })
  assert.equal(lib.history.versions(id).length, 2)
  lib.deliver(dir)
  put('img/item.txt', '12')
  lib.deliver(dir)
  const menu = await lib.menu(id)
  assert.equal(menu.draft, false)
  assert.deepEqual(
    menu.versions.map((v) => v.changes.find((f) => f.path === 'img/item.txt')?.status),
    ['A', 'M', 'D', 'A'],
  )
  assert.equal(menu.versions.filter((v) => v.changes.some((f) => f.path === 'index.html')).length, 1)
})

test('a file removed during a draft check keeps delivery history available', async (t) => {
  const { dir, lib, put } = workspace(t)
  put('a.bin', Buffer.alloc(4 * 1024 * 1024))
  const path = put('z.md', 'temporary')
  const { ref } = lib.deliver(dir)
  const [id] = ref.split('@')
  const checking = lib.menu(id)
  unlinkSync(path)
  const menu = await checking
  assert.equal(menu.draft, true)
  assert.equal(menu.versions.length, 1)
  put('z.md', 'temporary')
  assert.equal((await lib.menu(id)).draft, false)
})

test('the server quotes original source lines and filters on any selected position', (t) => {
  const { dir, lib, put } = workspace(t)
  put('sample.md', 'alpha\r\nbeta\r\ngamma\r\ndelta')
  const { ref } = lib.deliver(dir)
  const source = (line: number) => ({ type: 'source' as const, line, end_line: line, quote: 'stale client text' })
  const input = { ref, message: 'contrast', target: 'sample.md', positions: [source(2), source(4)] }
  const saved = annotate(lib, input)
  const {
    annotations: [note],
  } = feedback(lib, saved.note_ref)
  assert.deepEqual(
    note.positions.map((p) => 'quote' in p && p.quote),
    ['beta', 'delta'],
  )
  assert.equal(feedback(lib, ref, 'sample.md:4').annotations.length, 1)
  assert.equal(feedback(lib, ref, 'sample.md:3').annotations.length, 0)
  assert.throws(() => annotate(lib, { ...input, positions: [source(5)] }), { code: 'INVALID_RANGE' })
  assert.throws(() => annotate(lib, { ...input, ref: saved.note_ref }), { code: 'INVALID_TARGET' })
})

test('repeated creates, replies and result confirmations survive lost receipts; withdrawals preserve the discussion', (t) => {
  const { dir, lib, put } = workspace(t)
  put('index.html', 'page')
  const { ref } = lib.deliver(dir)
  const request_id = 'a'.repeat(24)
  const input = { ref, message: 'one', request_id }
  const note = annotate(lib, input)
  assert.deepEqual(annotate(lib, input), note)
  change(lib, note.note_ref, 'changed')
  const reply = { ref: note.note_ref, message: 'answer', request_id: 'b'.repeat(24) }
  annotate(lib, reply)
  annotate(lib, reply)
  assert.throws(() => change(lib, note.note_ref, 'lost edit'), { code: 'CONFLICT' })
  change(lib, note.note_ref, null)
  const [remaining] = feedback(lib, ref).annotations
  assert.equal(remaining.text, '')
  assert.equal(remaining.status, 'resolved')
  assert.deepEqual(
    remaining.replies.map((r) => [r.action, r.text]),
    [['reply', 'answer']],
  )
  for (let i = 0; i < 2; i++) confirmResult(lib, ref, 'index.html', 'size', { px: 14 }, request_id)
  assert.equal(feedback(lib, ref).results?.length, 1)
})

test('a screenshot survives cache eviction and disappears from review when its note is deleted', async (t) => {
  const { dir, lib, put, home } = workspace(t)
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  put('slide.png', image)
  const { ref } = lib.deliver(dir)
  const input = {
    ref,
    target: 'slide.png',
    request_id: 'd'.repeat(24),
    positions: [{ type: 'region' as const, quote: 'frame', rect: { x: 0, y: 0, width: 1, height: 1 } }],
    message: 'color',
  }
  assert.throws(() => annotate(lib, input, Buffer.from('hello')), { code: 'INVALID_IMAGE' })
  const note = annotate(lib, input, image)
  assert.deepEqual(annotate(lib, input, image), note)
  assert.throws(() => annotate(lib, input, Buffer.concat([image, Buffer.from('extra')])), { code: 'CONFLICT' })
  const path = (await lib.show(note.note_ref, [])).screenshot_file!
  assert.deepEqual(readFileSync(path), image)
  rmSync(join(home, 'cache'), { recursive: true })
  assert.deepEqual(readFileSync((await lib.show(note.note_ref, [])).screenshot_file!), image)
  change(lib, note.note_ref, null)
  assert.throws(() => lib.catalog.screenshot(note.id), { code: 'IMAGE_NOT_FOUND' })
  assert.throws(() => feedback(lib, note.note_ref), { code: 'NOTE_NOT_FOUND' })
})

test('an idempotency key protects one write, never a different action or value', (t) => {
  const { dir, lib, put } = workspace(t)
  put('one.html', 'one')
  put('two.html', 'two')
  const { ref } = lib.deliver(dir)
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
  const save = (file: string, payload: unknown) => confirmResult(lib, ref, file, 'choice', payload, request_id)
  save('one.html', { stars: 1, mode: 'dark' })
  save('one.html', { mode: 'dark', stars: 1 })
  assert.throws(() => save('one.html', { stars: 5 }), { code: 'CONFLICT' })
  assert.throws(() => save('two.html', { stars: 1, mode: 'dark' }), { code: 'CONFLICT' })
  assert.equal(feedback(lib, ref).results?.length, 1)
})
