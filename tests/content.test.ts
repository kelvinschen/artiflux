import assert from 'node:assert/strict'
import { existsSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Content } from '../src/server/content.ts'
import { BlobReader } from '../src/storage/batch.ts'
import { workspace } from './support.ts'

test('a page with 120 concurrent resource requests uses one manifest without extracting files', async (t) => {
  const { lib, home, dir, put } = workspace(t)
  const assets = Array.from({ length: 120 }, (_, i) => ({
    path: `images/${i}.bin`,
    bytes: Buffer.alloc(i === 119 ? 300_000 : i * 13, i),
  }))
  for (const { path, bytes } of assets) put(path, bytes)
  put('index.html', assets.map((f) => `<img src="${f.path}">`).join(''))
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const ls = t.mock.method(lib.history, 'files')
  const content = new Content(lib)
  try {
    const view = content.view(ref)
    const key = view.content.split('/')[2]
    assert.equal(view.files.length, 121)
    ls.mock.resetCalls()
    const response = await Promise.all(assets.map((f) => content.file(key, f.path)))
    for (const [i, { bytes }] of assets.entries()) assert.deepEqual(response[i], bytes)
    assert.equal(ls.mock.calls.length, 1)
    assert.ok(!existsSync(join(home, 'cache')))
  } finally {
    content.close()
  }
})

test('a missing blob fails immediately and the next read starts a fresh stream', { timeout: 5000 }, async (t) => {
  const { lib, dir, put } = workspace(t)
  put('data', 'ok')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const file = lib.revision({ id: ref.split('/v')[0] }).files[0]
  const reader = new BlobReader(lib.history)
  try {
    await assert.rejects(reader.read({ ...file, oid: '0'.repeat(file.oid.length) }), { code: 'GIT_ERROR' })
    assert.equal((await reader.read(file)).toString(), 'ok')
  } finally {
    reader.close()
  }
})

test('a working file can change without changing the pinned version or exposing other files', async (t) => {
  const { dir, lib, root, put } = workspace(t)
  put('index.html', 'v1')
  put('.env', 'private')
  const outside = join(root, 'outside')
  writeFileSync(outside, 'private')
  symlinkSync(outside, join(dir, 'link'))
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const content = new Content(lib)
  const key = (ref: string) => content.view(ref).content.split('/')[2]
  const draft = key(`draft:${ref.split('/v')[0]}`)
  try {
    put('index.html', 'v2')
    assert.equal((await content.file(draft, 'index.html')).toString(), 'v2')
    assert.equal((await content.file(key(ref), 'index.html')).toString(), 'v1')
    for (const path of ['../outside', '.env', 'link', '', '/outside', 'folder/../../outside']) {
      await assert.rejects(content.file(draft, path), { code: 'FILE_NOT_FOUND' })
    }
    assert.equal(lib.list().artifacts[0].latest_ref, ref)
  } finally {
    content.close()
  }
})
test('declared views belong to the checked snapshot, including order, titles and relative paths', (t) => {
  const { lib, dir, put } = workspace(t)
  const content = new Content(lib)
  t.after(() => content.close())
  put('style.css', 'body{}')
  put('client.js', '')
  put('report.md', 'Read the table')
  const preview = lib.preview(dir)
  assert.deepEqual(preview.views, [{ title: 'night-review', path: 'report.md' }])
  put('data/items.csv', 'Key,Value')
  assert.throws(() => lib.deliver(dir, { name: 'rail' }), {
    code: 'VIEW_REQUIRED',
    message: /items.csv.*report.md/,
  })
  put('index.html', 'choose')
  const one = lib.deliver(dir, { name: 'rail', title: '铁路' })
  const views = [
    { title: '说明', path: 'report.md' },
    { title: '试用', path: 'index.html' },
  ]
  put('artiflux.json', JSON.stringify({ views }))
  assert.deepEqual(content.view(`draft:${preview.id}`).views, views)
  const two = lib.deliver(dir)
  assert.deepEqual(content.view(one.ref).views, [{ title: '铁路', path: 'index.html' }])
  assert.deepEqual(content.view(two.ref).views, views)
  put('artiflux.json', JSON.stringify({ views: views.toReversed() }))
  assert.equal(lib.deliver(dir).ref, 'rail/v3')
  assert.deepEqual(content.view('rail').views, views.toReversed())
  assert.deepEqual(content.view(two.ref).views, views)
})

test('invalid declarations cannot advance the branch or start a broken preview', (t) => {
  const { lib, put, dir } = workspace(t)
  put('index.html', 'a')
  const { id } = lib.deliver(dir, { name: 'rail' })
  const head = lib.history.head(id)
  const page = { title: '方案', path: 'index.html' }
  for (const value of [
    null,
    [],
    [{}],
    [{ ...page, title: ' ' }],
    [page, { ...page, path: './index.html' }],
    ...['absent.html', 'artiflux.json', '/index.html', '../index.html'].map((path) => [{ ...page, path }]),
  ]) {
    put('artiflux.json', value ? JSON.stringify({ views: value }) : '{')
    assert.throws(() => lib.preview(dir), { code: 'INVALID_VIEWS', message: /artiflux.json/ })
    assert.throws(() => lib.deliver(dir), { code: 'INVALID_VIEWS' })
    assert.equal(lib.history.head(id), head)
  }
})

test('a JSON Canvas is one entry, with root-relative assets even in a subdirectory', (t) => {
  const { lib, dir, put } = workspace(t)
  const content = new Content(lib)
  t.after(() => content.close())
  const box = { x: -360, y: 20, width: 320, height: 400 }
  const canvas = JSON.stringify({
    nodes: [
      { ...box, type: 'file', id: 'pair', file: 'index.html', subpath: '#party-2' },
      { ...box, type: 'group', id: 'brand', color: '2', label: 'Brand' },
      { ...box, type: 'file', id: 'palette', file: 'assets/palette.svg' },
    ],
  })
  put('index.html', 'interactive')
  put('assets/palette.svg', '<svg/>')
  put('index.canvas', canvas)
  const preview = lib.preview(dir)
  assert.deepEqual(preview.views, [{ title: 'night-review', path: 'index.canvas' }])
  const first = lib.deliver(dir, { name: 'rail' })
  put('screens/review.canvas', canvas)
  const views = [
    { title: '原型', path: 'index.html' },
    { title: '画布', path: 'screens/review.canvas' },
  ]
  put('artiflux.json', JSON.stringify({ views }))
  const second = lib.deliver(dir)
  assert.deepEqual(content.view(first.ref).views, [{ title: 'rail', path: 'index.canvas' }])
  assert.deepEqual(content.view(second.ref).views, views)
  assert.deepEqual(content.view(`draft:${preview.id}`).views, views)
})

test('validate canvas geometry, colors and file references before advancing a delivery', (t) => {
  const { lib, dir, put } = workspace(t)
  put('board.canvas', '{}')
  const { id } = lib.deliver(dir, { name: 'rail' })
  const head = lib.history.head(id)
  const text = { id: 'a', type: 'text', text: 'Hello', x: 0, y: 0, width: 10, height: 10 }
  for (const invalid of [
    null,
    { nodes: [text, text] },
    { nodes: [{ ...text, x: 0.5 }] },
    { nodes: [{ ...text, height: 0 }] },
    { nodes: [{ ...text, type: 'file', file: '../a.png' }] },
    { nodes: [{ ...text, type: 'group', color: '7' }] },
    { nodes: [{ ...text, type: 'file', file: 'gone.svg' }] },
    { nodes: [{ ...text, type: 'file', file: 'board.canvas', subpath: 'oops' }] },
  ]) {
    put('board.canvas', invalid ? JSON.stringify(invalid) : '{')
    assert.throws(() => lib.preview(dir), { code: 'INVALID_CANVAS', message: /board.canvas/ })
    assert.throws(() => lib.deliver(dir), { code: 'INVALID_CANVAS' })
    assert.equal(lib.history.head(id), head)
  }
})
