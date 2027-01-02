import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import { annotate, change, complete, feedback, submitResult } from '../src/app/annotations.ts'
import { Desk } from '../src/app/desk.ts'
import { discussion, notice } from '../src/cli/feedback.ts'
import { uid } from '../src/storage/catalog.ts'
import { workspace } from './support.ts'

test('a whole submission has one receipt and input, with independent, non-reusable numbers', async (t) => {
  const { desk, lib, dir, put } = workspace(t)
  put('index.html', 'confirm')
  put('terms.md', 'one\ntwo')
  const { ref, id } = lib.deliver(dir, { name: 'night-review' })
  const spot = { type: 'element' as const, selector: '#confirm', quote: 'confirm', context: { theme: 'dark' } }
  const first = { message: 'button', target: 'index.html', positions: [spot] }
  const request = { ref, request_id: uid(), notes: [first, { message: 'terms', target: 'terms.md:2' }] }
  assert.throws(
    () => complete(lib, { ...request, notes: [first, { message: 'invalid', target: 'terms.md:99' }] }),
    { code: 'INVALID_RANGE' },
  )
  assert.deepEqual(feedback(lib, ref).annotations, [])
  assert.deepEqual(lib.catalog.inputs(id, 0).inputs, [])
  const saved = complete(lib, request)
  assert.deepEqual(saved.notes, ['night-review/note@1', 'night-review/note@2'])
  const [input] = lib.catalog.inputs(id, 0).inputs
  assert.ok(input.type === 'note')
  assert.deepEqual(input.notes[0].positions, [spot])
  assert.deepEqual(feedback(lib, saved.notes[0]).annotations[0].positions, [spot])
  change(lib, saved.notes[0], 'larger button')
  change(lib, saved.notes[1], null)
  assert.deepEqual(complete(lib, request), saved)
  assert.throws(() => complete(lib, { ...request, notes: [first] }), { code: 'CONFLICT' })
  assert.deepEqual(
    feedback(lib, ref).annotations.map((n) => n.text),
    ['larger button'],
  )
  assert.equal(lib.catalog.inputs(id, 0).inputs.length, 1)
  put('terms.md', 'updated')
  const v2 = lib.deliver(dir)
  const third = annotate(lib, { ref: v2.ref, message: 'whole version' })
  assert.equal(third.note_ref, 'night-review/note@3')
  assert.equal((await desk.show(saved.notes[0], [])).ref, ref)
  assert.ok((await desk.show(third.note_ref, [])).snapshot_directory)
})

test('watch and the open list share short, readable locations and keep the whole opinion', async (t) => {
  const { lib, home, dir, put } = workspace(t)
  const quote = `第一行\n${'🌙'.repeat(119)}最后一行`
  const message = `第一条意见\n${'不要截断'.repeat(40)}`
  put('terms.md', quote)
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const env = { ...process.env, ARTIFLUX_HOME: home }
  const watch = spawn(process.execPath, ['dist/cli.js', 'watch', 'night-review', '--once', '--timeout', '8'], {
    env,
  })
  const output = text(watch.stdout)
  t.after(() => {
    watch.kill()
  })
  await once(watch.stderr, 'data')
  const saved = complete(lib, { ref, request_id: uid(), notes: [{ target: 'terms.md:1-2', message }] })
  const read = (...args: string[]) =>
    execFileSync(process.execPath, ['dist/cli.js', 'annotate', ...args], { env, encoding: 'utf8' })
  const summary = read('night-review')
  assert.equal(await output, summary.replace('1 open', '1 new'))
  assert.equal(
    summary,
    `night-review/v1 · 1 open · web\n\nnote@1  terms.md:1-2\n  > 第一行\n  > ${'🌙'.repeat(115)}…\n  ${message.replace('\n', '\n    ')}\n`,
  )
  const [note] = saved.notes
  annotate(lib, { ref: note, message: 'past answer' }, 'agent')
  annotate(lib, { ref: note, message: 'follow up' }, 'alex')
  assert.doesNotMatch(read('night-review'), /past answer/)
  assert.match(read('night-review'), /alex {2}follow up/)
  assert.match(read(note), /最后一行[\s\S]*past answer[\s\S]*follow up/)
  assert.equal(JSON.parse(read('night-review', '--json')).annotations[0].positions[0].quote, quote)
})

test('short note references retain authors, original versions and non-text locations', (t) => {
  const { lib, dir, put } = workspace(t)
  put('terms.md', 'one\ntwo\nthree')
  put('page.html', '<button>Confirm</button>')
  put('data.json', '{"p":[1]}')
  put('clip.mp4', 'video')
  put('artiflux.json', JSON.stringify({ views: [{ path: 'page.html', title: 'Confirm' }] }))
  const { id, ref } = lib.deliver(dir, { name: 'night-review' })
  const first = complete(
    lib,
    {
      ref,
      request_id: uid(),
      notes: [
        {
          message: 'two excerpts',
          target: 'terms.md',
          positions: [
            { type: 'source', line: 1, end_line: 1, quote: '' },
            { type: 'source', line: 3, end_line: 3, quote: '' },
          ],
        },
        {
          message: 'button',
          target: 'page.html',
          positions: [
            {
              type: 'element',
              selector: 'body > button',
              quote: 'Confirm',
              context: { train: 'LH 028', seats: 8 },
            },
          ],
        },
        { message: 'value', target: 'data.json', positions: [{ type: 'json', pointer: '/p/0', quote: '1' }] },
        {
          message: 'frame',
          target: 'clip.mp4',
          positions: [{ type: 'region', time: 2, end_time: 3, rect: { x: 0.2, y: 0.1, width: 0.4, height: 0.5 } }],
        },
      ],
    },
    'alex',
  )
  const input = lib.catalog.inputs(id, 0).inputs[0]
  const event = notice(input).join('\n')
  assert.match(event, /note@1 {2}terms.md:1, 3\n {2}> one\n {2}> three/)
  assert.match(
    event,
    /note@2 {2}Confirm {2}page.html button\n {2}> Confirm\n {2}context {"train":"LH 028","seats":8}/,
  )
  assert.match(event, /note@3 {2}data.json#\/p\/0/)
  assert.match(event, /note@4 {2}clip.mp4 2–3s region 20%,10% 40%×50%/)
  put('artiflux.json', JSON.stringify({ views: [{ path: 'page.html', title: 'Payment' }] }))
  put('terms.md', 'one')
  const next = lib.deliver(dir)
  annotate(lib, { ref: next.ref, message: 'whole version' }, 'sam')
  annotate(lib, { ref: first.notes[0], action: 'resolve', message: 'checked' }, 'agent')
  annotate(lib, { ref: first.notes[0], action: 'reopen' }, 'alex')
  const overview = discussion(feedback(lib, 'night-review')).join('\n')
  assert.match(overview, /night-review\/v2 · 5 open\n/)
  assert.match(overview, /note@1 {2}terms.md:1, 3 {2}v1 {2}alex/)
  assert.match(overview, /note@2 {2}Confirm {2}page.html button {2}v1 {2}alex/)
  assert.match(overview, /context {"train":"LH 028","seats":8}/)
  assert.match(overview, /note@5 {2}sam/)
  assert.match(overview, /↳ agent {2}checked/)
  assert.doesNotMatch(overview, /resolve|reopen/)
  assert.match(
    discussion(feedback(lib, first.notes[0])).join('\n'),
    /agent · resolve {2}checked\n {2}↳ alex · reopen/,
  )
})

test('watchers start at the current input, filter independently, and follow only browser writes', async (t) => {
  const { lib, dir, put } = workspace(t)
  const desk = new Desk(lib, 'codex')
  const target = 'index.html'
  put(target, 'one')
  const { ref, id } = lib.deliver(dir, { name: 'night-review' })
  const {
    notes: [thread],
  } = complete(lib, { ref, notes: [{ target, message: 'existing' }], request_id: uid() })
  const all = desk.watch(id, { timeout: 5 })
  const notes = desk.watch(ref, { only: 'note', once: true, timeout: 5 })
  const replies = desk.watch(`${lib.origin}/a/${thread}`, { once: true, timeout: 5 })
  const [a, b, c] = [all.next(), notes.next(), replies.next()]
  // Let the three async generators establish their cursors before writing.
  await new Promise<void>((resolve) => setImmediate(resolve))
  await desk.annotate({ ref: thread, message: 'agent reply' })
  const cli = await desk.annotate({ ref, message: 'agent note' })
  annotate(lib, { ref: thread, action: 'resolve' }, 'web', true)
  put(target, 'two')
  const next = lib.deliver(dir)
  const newer = complete(lib, { ref: next.ref, request_id: uid(), notes: [{ target, message: 'new version' }] })
  const older = complete(lib, {
    ref,
    request_id: uid(),
    notes: [
      { target, message: 'first' },
      { target, message: 'second' },
    ],
  })
  annotate(lib, { ref: cli.note_ref, message: 'other thread' }, 'web', true)
  const reply = { ref: thread, message: 'open again', action: 'reopen' as const, request_id: uid() }
  annotate(lib, reply, 'web', true)
  annotate(lib, reply, 'web', true)
  const [one, two, three] = await Promise.all([a, b, c])
  assert.ok(one.value?.type === 'note')
  assert.deepEqual(
    one.value.notes.map((n) => n.note_ref),
    newer.notes,
  )
  assert.ok(two.value?.type === 'note')
  assert.deepEqual(
    two.value.notes.map((n) => n.note_ref),
    older.notes,
  )
  assert.deepEqual(three.value, {
    type: 'reply',
    ref,
    note_ref: thread,
    author: 'web',
    text: 'open again',
    status: 'open',
  })
  assert.equal((await notes.next()).done, true)
  assert.equal((await replies.next()).done, true)
  assert.deepEqual((await all.next()).value, two.value)
  assert.equal((await all.next()).value?.type, 'reply')
  assert.deepEqual((await all.next()).value, three.value)
  await all.return()
  assert.equal(lib.catalog.inputs(id, 0).inputs.length, 5)
})

test('one current result per key across reviewers and a silent retry', (t) => {
  const { lib, dir, put } = workspace(t)
  put('index.html', 'one')
  const { ref, id } = lib.deliver(dir, { name: 'night-review' })
  const decide = (author: string, choice: string, key = uid()) =>
    submitResult(lib, ref, 'index.html', 'contrast', { choice }, key, author)
  const first = decide('alice', 'dark')
  decide('bob', 'light')
  decide('alice', 'brighter')
  decide('alice', 'dark', first.id)
  assert.throws(() => decide('alice', 'changed', first.id), { code: 'CONFLICT' })
  assert.deepEqual(
    feedback(lib, 'night-review').results?.map((r) => [r.author, r.payload]),
    [['alice', { choice: 'brighter' }]],
  )
  assert.deepEqual(
    lib.catalog.inputs(id, 0).inputs.map((i) => i.type === 'result' && i.payload),
    [{ choice: 'dark' }, { choice: 'light' }, { choice: 'brighter' }],
  )
})

test('CLI watch keeps JSON lines clean, including on timeout and error', async (t) => {
  const { lib, home, dir, put } = workspace(t)
  put('index.html', 'one')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  function watch(...args: string[]) {
    const child = spawn(process.execPath, ['dist/cli.js', '--json', 'watch', ...args], {
      env: { ...process.env, ARTIFLUX_HOME: home },
    })
    t.after(() => {
      child.kill()
    })
    return { child, output: text(child.stdout), exit: once(child, 'exit') }
  }
  const live = watch('night-review', '--only', 'note', '--once', '--timeout', '8')
  const [diagnostic] = await once(live.child.stderr, 'data')
  assert.match(String(diagnostic), /Watching night-review/)
  const message = 'first\nsecond'
  submitResult(lib, ref, 'index.html', 'decision', true)
  complete(lib, {
    ref,
    notes: [
      { target: 'index.html', message },
      { target: 'index.html', message: 'and this' },
    ],
    request_id: uid(),
  })
  assert.equal((await live.exit)[0], 0)
  const line = await live.output
  assert.equal(line.trim().split('\n').length, 1)
  assert.deepEqual(
    JSON.parse(line).notes.map((n: { text: string }) => n.text),
    [message, 'and this'],
  )
  const timeout = watch(ref, '--timeout', '1')
  assert.equal((await timeout.exit)[0], 0)
  assert.equal(await timeout.output, '')
  const missing = watch('night-review/note@999')
  const err = text(missing.child.stderr)
  assert.equal((await missing.exit)[0], 1)
  assert.equal(await missing.output, '')
  assert.equal(JSON.parse(await err).error.code, 'NOTE_NOT_FOUND')
})

test('canvas watch identifies repeated files, derives intersecting nodes and validates source lines in the node', async (t) => {
  const { lib, desk, put, dir } = workspace(t)
  put('ticket.html', '<button>pay</button>')
  put('data.csv', 'name,price\none,4\ntwo,8')
  const box = { type: 'file', width: 300, height: 200, y: 0 }
  const nodes = [
    { ...box, id: 'data', file: 'data.csv', x: -340 },
    { ...box, id: 'pair', file: 'ticket.html', subpath: '#party-2', x: 0 },
    { ...box, id: 'family', file: 'ticket.html', subpath: '#party-4', x: 340 },
  ]
  put('index.canvas', JSON.stringify({ nodes }))
  const { ref } = lib.deliver(dir, { name: 'rail' })
  const target = 'index.canvas'
  const point = { type: 'element' as const, selector: '#pay', quote: 'pay', context: { people: 3 } }
  const spot = { type: 'canvas_region' as const, rect: { x: -180, y: 15, width: 300, height: 50 } }
  for (const position of [
    { ...point, node: { id: 'missing' } },
    { ...point, node: { id: 'pair', page: { path: '../outside' } } },
    { ...spot, nodes: [{ id: 'family' }] },
    { type: 'canvas_point' as const, x: 0, y: 0, node: { id: 'missing' } },
  ])
    assert.throws(
      () =>
        complete(lib, { ref, request_id: uid(), notes: [{ target, message: 'invalid', positions: [position] }] }),
      { code: 'INVALID_TARGET' },
    )
  const ready = Promise.withResolvers<void>()
  const stream = desk.watch('rail', { once: true, timeout: 5 }, ready.resolve)
  const next = stream.next()
  await ready.promise
  complete(lib, {
    ref,
    request_id: uid(),
    notes: [
      { target, message: 'item', positions: [{ ...point, node: { id: 'pair', file: 'wrong.html' } }] },
      { target, message: 'compare', positions: [spot] },
      {
        target,
        message: 'two',
        positions: [
          {
            type: 'cell',
            node: { id: 'data' },
            row: 2,
            column: 1,
            column_name: 'price',
            quote: '8',
            line: 3,
            end_line: 3,
          },
        ],
      },
    ],
  })
  const { value } = await next
  assert.ok(value && value.type === 'note')
  assert.equal(value.notes.length, 3)
  const first = value.notes[0].positions[0]
  assert.ok(first.type === 'element')
  assert.deepEqual(first.node, {
    id: 'pair',
    file: 'ticket.html',
    subpath: '#party-2',
    width: 300,
    height: 200,
  })
  const output = notice(value).join('\n')
  assert.match(output, /index.canvas #pair ticket.html#party-2 300×200 #pay/)
  assert.match(output, /canvas -180,15 300×50 · #data data.csv 300×200 · #pair ticket.html#party-2/)
  assert.match(output, /#data data.csv 300×200 3 \[price\]/)
  assert.doesNotMatch(output, /#family/)
  assert.deepEqual(feedback(lib, ref, 'ticket.html').annotations, [])
  assert.equal(feedback(lib, ref, target).annotations.length, 3)
})
