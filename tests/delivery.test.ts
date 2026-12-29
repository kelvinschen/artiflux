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
import { workspace } from './support.ts'

test('preview is live and only an explicit delivery pins files and messages', (t) => {
  const { dir, lib, put, home } = workspace(t)
  put('index.md', 'documentation')
  put('index.html', '<p>night</p>')
  put('assets/票价 "A".css', 'a {\r\n  color: red;\r\n}\r\n')
  put('assets/icons/logo.svg', '<svg/>')
  assert.equal(lib.preview(dir).entry, 'index.html')
  assert.deepEqual(lib.list().artifacts, [])
  const one = lib.deliver(dir, '请核对票价')
  assert.ok(one.created)
  assert.match(one.ref, /@1$/)
  const [id] = one.ref.split('@')
  assert.deepEqual(lib.deliver(dir, '这个说明不会覆盖上一版'), { ...one, created: false })
  assert.equal(lib.list('NIGHT').artifacts[0].latest_ref, one.ref)
  assert.equal(lib.show(one.url, []).entry, 'index.html')
  assert.deepEqual(lib.show(id, []).root, ['assets/', 'index.html', 'index.md'])
  assert.deepEqual(lib.show(id, ['assets']).directories, [
    { path: 'assets/', entries: ['icons/', '票价 "A".css'] },
  ])
  assert.ok(!existsSync(join(home, 'cache')))
  const files = lib.show(one.ref, ['assets/票价 "A".css']).files!
  assert.equal(readFileSync(files[0].snapshot_file, 'utf8'), 'a {\r\n  color: red;\r\n}\r\n')
  assert.equal(statSync(files[0].snapshot_file).mode & 0o222, 0)
  put('index.html', '<p>day</p>')
  put('notes.csv', 'A,1')
  rmSync(join(dir, 'index.md'))
  lib.preview(dir)
  assert.equal(lib.show(id, []).ref, one.ref)
  const two = lib.deliver(dir, '第二次')
  assert.equal(two.ref, `${id}@2`)
  assert.equal(lib.show(one.url, []).latest_ref, two.ref)
  assert.equal(lib.show(id, []).ref, two.ref)
  assert.deepEqual(lib.diff(one.ref, two.ref).changes, {
    'index.html': 'modified',
    'index.md': 'deleted',
    'notes.csv': 'added',
  })
  assert.match(lib.diff(one.ref, two.url).url, /\/2\?base=1$/)
  assert.throws(() => lib.diff(id, one.ref), { code: 'VERSION_REQUIRED' })
  assert.throws(() => lib.show(`${id}@9`, []), { code: 'VERSION_NOT_FOUND' })
  assert.throws(() => lib.show(id, ['../other']), { code: 'FILE_NOT_FOUND' })
})

test('the source repo and filters stay untouched, hidden files and symlinks stay private', (t) => {
  const { dir, lib, put, root } = workspace(t)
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
  const { ref } = lib.deliver(dir)
  assert.equal(lib.show(ref, []).file_count, 1)
  assert.deepEqual(readFileSync(lib.show(ref, ['index.md']).files![0].snapshot_file), bytes)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), index)
  assert.equal(git('status', '--porcelain'), state)
  assert.equal(git('symbolic-ref', 'HEAD').trim(), 'refs/heads/business')
})

test('identical directory names have independent histories and snapshots outlive the original', (t) => {
  const { lib, dir, put, root, home } = workspace(t)
  const other = join(root, 'other/night-review')
  mkdirSync(other, { recursive: true })
  put('a', 'same')
  writeFileSync(join(other, 'a'), 'same')
  const one = lib.deliver(dir)
  const another = lib.deliver(other)
  assert.notEqual(one.ref, another.ref)
  assert.throws(() => lib.diff(one.ref, another.ref), { code: 'INVALID_DIFF' })
  assert.equal(lib.list('night').artifacts.length, 2)
  renameSync(dir, join(root, 'moved'))
  const before = lib.list()
  const old = lib.show(one.ref, ['a'])
  assert.deepEqual(lib.list(), before)
  assert.equal(old.working_directory, null)
  assert.equal(readFileSync(old.files![0].snapshot_file, 'utf8'), 'same')
  assert.throws(() => lib.deliver(home), { code: 'INVALID_DIRECTORY' })
  assert.throws(() => lib.preview(root), { code: 'INVALID_DIRECTORY' })
  assert.throws(() => lib.deliver(join(other, 'a')), { code: 'NO_DIRECTORY' })
})
