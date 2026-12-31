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
