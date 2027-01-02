import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Desk } from '../src/app/desk.ts'
import { workspace } from './support.ts'

test('preview is live and only an explicit delivery pins files and messages', async (t) => {
  const { desk, dir, lib, put, home } = workspace(t)
  put('index.md', 'documentation')
  put('index.html', '<p>night</p>')
  put('assets/票价 "A".css', 'a {\r\n  color: red;\r\n}\r\n')
  put('assets/icons/logo.svg', '<svg/>')
  assert.equal(lib.preview(dir).views[0].path, 'index.html')
  assert.deepEqual(lib.list().artifacts, [])
  const one = lib.deliver(dir, { name: 'night-review', message: '请核对票价' })
  assert.ok(one.created)
  assert.match(one.ref, /\/v1$/)
  const [id] = one.ref.split('/v')
  assert.deepEqual(lib.deliver(dir, { message: '这个说明不会覆盖上一版' }), { ...one, created: false })
  assert.equal(lib.list('NIGHT').artifacts[0].latest_ref, one.ref)
  assert.equal((await desk.show(one.url, [])).views[0].path, 'index.html')
  assert.deepEqual((await desk.show(id, [])).root, ['assets/', 'index.html', 'index.md'])
  assert.deepEqual((await desk.show(id, ['assets'])).directories, [
    { path: 'assets/', entries: ['icons/', '票价 "A".css'] },
  ])
  assert.ok(!existsSync(join(home, 'cache')))
  const files = (await desk.show(one.ref, ['assets/票价 "A".css'])).files!
  assert.equal(readFileSync(files[0].snapshot_file, 'utf8'), 'a {\r\n  color: red;\r\n}\r\n')
  assert.equal(statSync(files[0].snapshot_file).mode & 0o222, 0)
  put('index.html', '<p>day</p>')
  put('notes.csv', 'A,1')
  rmSync(join(dir, 'index.md'))
  lib.preview(dir)
  assert.equal((await desk.show(id, [])).ref, one.ref)
  const two = lib.deliver(dir, { message: '第二次' })
  assert.equal(two.ref, `${id}/v2`)
  assert.equal((await desk.show(one.url, [])).latest_ref, two.ref)
  assert.equal((await desk.show(id, [])).ref, two.ref)
  assert.deepEqual(lib.diff(one.ref, two.ref).changes, {
    'index.html': 'modified',
    'index.md': 'deleted',
    'notes.csv': 'added',
  })
  assert.equal(one.url, two.url)
  assert.equal((await desk.show(one.url, [])).ref, two.ref)
  assert.equal((await desk.show(one.ref, [])).url, `${one.url}/v1`)
  assert.throws(() => lib.diff(id, one.ref), { code: 'VERSION_REQUIRED' })
  await assert.rejects(desk.show(`${id}/v9`, []), { code: 'VERSION_NOT_FOUND' })
  await assert.rejects(desk.show(id, ['../other']), { code: 'FILE_NOT_FOUND' })
})

test('the source repo and filters stay untouched, hidden files and symlinks stay private', async (t) => {
  const { desk, dir, lib, put, root } = workspace(t)
  const bytes = Buffer.from('A\r\nB\r\n')
  put('index.md', bytes)
  put('.gitattributes', '* text eol=lf\n')
  put('.env', 'PRIVATE')
  put('node_modules/pkg/file', 'PRIVATE')
  put('.cache/note.txt', 'PRIVATE')
  writeFileSync(join(root, 'private.txt'), 'PRIVATE')
  symlinkSync(join(root, 'private.txt'), join(dir, 'leak'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
  git('init', '-q', '-b', 'business')
  git('add', '.env')
  const state = git('status', '--porcelain')
  const index = readFileSync(join(dir, '.git/index'))
  const { ref, skipped } = lib.deliver(dir, { name: 'night-review' })
  assert.deepEqual(skipped, ['.cache', '.env', '.git', '.gitattributes', 'leak', 'node_modules'])
  assert.equal((await desk.show(ref, [])).file_count, 1)
  assert.deepEqual(readFileSync((await desk.show(ref, ['index.md'])).files![0].snapshot_file), bytes)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), index)
  assert.equal(git('status', '--porcelain'), state)
  assert.equal(git('symbolic-ref', 'HEAD').trim(), 'refs/heads/business')
})

test('identical directory names have independent histories and snapshots outlive the original', async (t) => {
  const { desk, lib, dir, put, root, home } = workspace(t)
  const other = join(root, 'other/night-review')
  mkdirSync(other, { recursive: true })
  put('a', 'same')
  writeFileSync(join(other, 'a'), 'same')
  const one = lib.deliver(dir, { name: 'night-review' })
  const another = lib.deliver(other, { name: 'other-night' })
  assert.notEqual(one.ref, another.ref)
  assert.throws(() => lib.diff(one.ref, another.ref), { code: 'INVALID_DIFF' })
  assert.equal(lib.list('night').artifacts.length, 2)
  renameSync(dir, join(root, 'moved'))
  const before = lib.list()
  const old = await desk.show(one.ref, ['a'])
  assert.deepEqual(lib.list(), before)
  assert.equal(old.working_directory, null)
  assert.equal(readFileSync(old.files![0].snapshot_file, 'utf8'), 'same')
  assert.throws(() => lib.deliver(home), { code: 'INVALID_DIRECTORY' })
  assert.throws(() => lib.preview(root), { code: 'INVALID_DIRECTORY' })
  assert.throws(() => lib.deliver(join(other, 'a')), { code: 'NO_DIRECTORY' })
})

test('a snapshot keeps the directory together, so a page still finds its assets', async (t) => {
  const { desk, lib, dir, put } = workspace(t)
  put('index.html', '<link rel="stylesheet" href="css/票价.css">')
  put('css/票价.css', 'h1{color:red}')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const { snapshot_directory, files } = await desk.show(ref, ['index.html'])
  assert.equal(files![0].snapshot_file, join(snapshot_directory!, 'index.html'))
  assert.equal(readFileSync(join(snapshot_directory!, 'css/票价.css'), 'utf8'), 'h1{color:red}')
})

test('an artifact continues from another directory, but never takes over a delivered one', async (t) => {
  const { desk, lib, dir, put, root } = workspace(t)
  put('a', 'one')
  const one = lib.deliver(dir, { name: 'night-review' })
  const [id] = one.ref.split('/v')
  assert.equal((await desk.show(id, [])).undelivered_changes, false)
  const moved = join(root, 'moved')
  renameSync(dir, moved)
  writeFileSync(join(moved, 'a'), 'two')
  lib.preview(moved)
  assert.equal((await desk.deliver(moved, { to: id })).ref, `${id}/v2`)
  writeFileSync(join(moved, 'a'), 'three')
  const shown = await desk.show(id, [])
  assert.equal(shown.undelivered_changes, true)
  assert.deepEqual(
    shown.versions?.map((v) => v.ref),
    [one.ref, `${id}/v2`],
  )
  put('a', 'unrelated')
  const other = lib.deliver(dir, { name: 'other' })
  await assert.rejects(desk.deliver(dir, { to: id }), { code: 'CONFLICT' })
  assert.equal(lib.deliver(dir).ref, other.ref)
})

test('a name is an explicit site identity, independent of the title, path and delivery message', async (t) => {
  const { lib, dir, root, put } = workspace(t)
  put('index.md', 'hello')
  const desk = new Desk(lib, 'codex')
  await assert.rejects(desk.deliver(dir, {}), { code: 'NAME_REQUIRED' })
  for (const name of [
    'Night',
    'foo_bar',
    '夜间余票',
    '-leading',
    'trailing-',
    'has--gap',
    'a/b',
    `af_${'a'.repeat(24)}`,
  ]) {
    await assert.rejects(desk.deliver(dir, { name }), { code: 'INVALID_NAME' })
  }
  assert.deepEqual(lib.list().artifacts, [])
  const one = await desk.deliver(dir, { name: 'rail-night-2', title: '余票原型', message: '请看暗色' })
  assert.equal(one.ref, 'rail-night-2/v1')
  assert.equal(one.url, `${lib.origin}/a/rail-night-2`)
  const named = await desk.show('rail-night-2', [])
  assert.equal(named.title, '余票原型')
  assert.equal(named.message, '请看暗色')
  assert.equal((await desk.show(one.id, [])).ref, one.ref)
  for (const query of ['rail-night-2', '余票', one.id, dir]) {
    assert.deepEqual(
      lib.list(query).artifacts.map((a) => a.id),
      [one.id],
    )
  }
  await assert.rejects(desk.deliver(dir, { name: 'replacement' }), {
    code: 'CONFLICT',
    message: /rail-night-2.*local/,
  })
  const other = join(root, 'other')
  mkdirSync(other)
  writeFileSync(join(other, 'x'), 'z')
  await assert.rejects(desk.deliver(other, { name: 'rail-night-2' }), { code: 'NAME_TAKEN', message: /余票原型/ })
  const two = await desk.deliver(other, { name: 'my-report' })
  assert.equal((await desk.show(two.id, [])).title, 'my-report')
  assert.ok(lib.list('', { size: true }).artifacts.every((a) => a.bytes! > 0))
})
test('one delivery creates the named work folder association, and only a missing work tree is restored', async (t) => {
  const { home, lib, desk, root } = workspace(t)
  const work = join(home, 'work', 'rail-prototype')
  mkdirSync(work, { recursive: true })
  const index = join(work, 'index.html')
  const css = join(work, 'night.css')
  writeFileSync(index, 'v1')
  writeFileSync(css, 'body{}')
  assert.equal(lib.preview(work).views[0].title, 'rail-prototype')
  assert.equal(lib.list().artifacts.length, 0)
  const first = await desk.deliver(work, {})
  assert.equal(first.ref, 'rail-prototype/v1')
  assert.equal(lib.list(process.cwd()).artifacts[0].id, first.id)
  writeFileSync(index, 'v2')
  const second = await desk.deliver(work, {})
  assert.equal(second.url, first.url)
  rmSync(css)
  writeFileSync(index, 'draft')
  assert.ok((await desk.show(first.id, [])).undelivered_changes)
  assert.equal(existsSync(css), false)
  assert.equal(readFileSync(index, 'utf8'), 'draft')
  renameSync(work, join(root, 'moved'))
  assert.equal((await desk.show(first.ref, ['index.html'])).working_directory, null)
  assert.equal((await desk.show(first.id, [])).working_directory, work)
  assert.equal(readFileSync(index, 'utf8'), 'v2')
  assert.equal(readFileSync(css, 'utf8'), 'body{}')
  writeFileSync(index, 'v3')
  assert.equal((await desk.deliver(work, {})).ref, 'rail-prototype/v3')
  assert.equal(readFileSync((await desk.show(second.ref, ['index.html'])).files![0].snapshot_file, 'utf8'), 'v2')
})

test('the data store admits only real individual work directories', (t) => {
  const { home, lib, dir, put } = workspace(t)
  put('index.md', 'outside')
  lib.deliver(dir, { name: 'taken' })
  const work = join(home, 'work', 'taken')
  mkdirSync(join(work, 'nested'), { recursive: true })
  writeFileSync(join(work, 'index.md'), 'unrelated')
  assert.throws(() => lib.deliver(work), { code: 'NAME_TAKEN' })
  symlinkSync(join(home, 'history.git'), join(home, 'work', 'repo'))
  for (const bad of [home, join(home, 'work'), join(home, 'work', 'repo'), join(work, 'nested')]) {
    assert.throws(() => lib.preview(bad), { code: 'INVALID_DIRECTORY' })
    assert.throws(() => lib.deliver(bad), { code: 'INVALID_DIRECTORY' })
  }
  assert.equal(lib.list().artifacts.length, 1)
})
