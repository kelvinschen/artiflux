import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { type TestContext, test } from 'node:test'
import { annotate, change, complete, feedback, submitResult } from '../src/app/annotations.ts'
import { Desk } from '../src/app/desk.ts'
import { config, Library } from '../src/app/library.ts'
import { Remote } from '../src/app/remote.ts'
import { discussion, notice } from '../src/cli/feedback.ts'
import { deviceToken } from '../src/cli/login.ts'
import { Problem } from '../src/core/model.ts'
import { createAppServer } from '../src/server/server.ts'
import { freePort, workspace } from './support.ts'

const binary = resolve('dist/cli.js')

/** A shared server, and people with their own stores on their own machines. */
async function team(t: TestContext) {
  const local = workspace(t)
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const hub = new Library({ home: join(local.root, 'hub'), origin: url, shared: true })
  const listen = async () => {
    const server = createAppServer(hub).listen(port, '127.0.0.1')
    await once(server, 'listening')
    return server
  }
  let server = await listen()
  const stop = async () => {
    server.closeAllConnections()
    server.close()
    await once(server, 'close')
  }
  t.after(async () => {
    if (server.listening) await stop()
    hub.close()
  })
  async function enrol(name: string, lib: Library, author = 'codex') {
    const desk = new Desk(lib, author)
    const token = hub.catalog.addToken(name)
    await desk.login(url, token)
    return { desk, token }
  }
  function machine(name: string) {
    const lib = new Library({ home: join(local.root, name), origin: 'http://127.0.0.1:4318' })
    t.after(() => lib.close())
    return lib
  }
  const restart = async () => {
    server = await listen()
  }
  return { ...local, hub, url, port, enrol, machine, stop, restart }
}

const png = () => {
  const image = Buffer.alloc(24)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(image)
  image.write('IHDR', 12, 'ascii')
  image.writeUInt32BE(3, 16)
  image.writeUInt32BE(2, 20)
  return image
}

test('share moves history and all feedback, redirects a renamed Artifact and releases the local branch', async (t) => {
  const { lib, dir, put, hub, url, enrol, home } = await team(t)
  const { desk } = await enrol('kyran', lib)
  put('index.html', '<p>one</p>')
  put('assets/a.css', 'p{}')
  put('old.txt', 'dropped')
  const one = await desk.deliver(dir, { name: 'night-review', title: '夜间余票', message: '第一版\n\n说明' })
  const { id } = one
  const shot = complete(lib, {
    ref: one.ref,
    request_id: 'a'.repeat(24),
    notes: [
      {
        target: 'index.html',
        message: '太暗',
        positions: [{ type: 'region', rect: { x: 0, y: 0, width: 1, height: 1 } }],
        png: `data:image/png;base64,${png().toString('base64')}`,
      },
    ],
  })
  await desk.annotate({ ref: shot.notes[0], action: 'resolve', message: '已提亮' })
  put('index.html', '<p>two</p>')
  rmSync(join(dir, 'old.txt'))
  const two = await desk.deliver(dir, {})
  annotate(lib, { ref: two.ref, message: '还差一点' })
  submitResult(lib, two.ref, 'index.html', 'choice', { ok: true })
  submitResult(lib, one.ref, 'index.html', 'choice', { ok: false })
  const before = lib.history.versions(id)
  const plan = await desk.share('night-review', url, { as: 'rail-night' })
  assert.ok(!plan.shared)
  assert.deepEqual(
    [plan.versions, plan.annotations, plan.results, plan.files],
    [2, 2, 1, ['assets/a.css', 'index.html', 'old.txt']],
  )
  assert.equal(lib.catalog.find(id).name, 'night-review')
  assert.deepEqual(hub.list().artifacts, [])
  const done = await desk.share('night-review', url, { yes: true, as: 'rail-night' })
  assert.equal(done.url, `${url}/a/rail-night`)
  assert.deepEqual(await desk.share('rail-night'), done)
  await assert.rejects(desk.share('rail-night', url, { as: 'new-name' }), { code: 'ALREADY_SHARED' })
  const after = hub.history.versions(id)
  assert.deepEqual(
    after.map((v) => [v.message, v.created_at]),
    before.map((v) => [v.message, v.created_at]),
  )
  assert.deepEqual(new Set(after.map((v) => v.author)), new Set(['kyran/codex']))
  const old = feedback(hub, 'rail-night/v1').annotations[0]
  assert.equal(old.author, 'kyran')
  assert.equal(old.note_ref, 'rail-night/note@1')
  assert.deepEqual(
    old.replies.map((r) => [r.action, r.author, r.text]),
    [['resolve', 'kyran/codex', '已提亮']],
  )
  assert.deepEqual(old.screenshot, { width: 3, height: 2 })
  assert.deepEqual(Buffer.from(hub.catalog.screenshot(id, old.id)), png())
  const [current] = feedback(hub, 'rail-night').results!
  assert.deepEqual(current.payload, { ok: false })
  assert.equal(current.ref, 'rail-night/v1')
  assert.equal(current.author, 'kyran')
  assert.equal(current.target, 'index.html')
  assert.equal(lib.history.head(id), '')
  assert.deepEqual(lib.catalog.notes(id), [])
  assert.throws(() => annotate(lib, { ref: one.ref, message: 'x' }), { code: 'SHARED' })
  await assert.rejects(desk.feedback('night-review'), { code: 'NOT_FOUND' })
  assert.equal((await desk.feedback('rail-night')).annotations[0].note_ref, 'rail-night/note@2')
  const answer = await desk.annotate({ ref: 'rail-night/note@2', message: '在改' })
  assert.equal(answer.url, `${done.url}/note@2`)
  assert.equal(feedback(hub, 'rail-night/note@2').annotations[0].replies[0].author, 'kyran/codex')
  const [remoteNote] = (await desk.feedback('rail-night/note@1')).annotations
  assert.ok(remoteNote.screenshot_file?.startsWith(join(home, 'cache', 'screenshots')))
  assert.deepEqual(readFileSync(remoteNote.screenshot_file!), png())
  const shown = await desk.show('rail-night/note@1', [])
  assert.equal(shown.screenshot_file, remoteNote.screenshot_file)
  assert.deepEqual(readFileSync(shown.screenshot_file!), png())
  assert.equal(readFileSync(shown.files![0].snapshot_file, 'utf8'), '<p>one</p>')
  assert.equal(readFileSync(join(shown.snapshot_directory!, 'assets/a.css'), 'utf8'), 'p{}')
  assert.equal(shown.title, '夜间余票')
  assert.deepEqual((await desk.diff('rail-night/v1', 'rail-night/v2')).changes, {
    'index.html': 'modified',
    'old.txt': 'deleted',
  })
  rmSync(join(home, 'cache'), { recursive: true })
  assert.deepEqual(readFileSync((await desk.show('rail-night/note@1', [])).screenshot_file!), png())
  assert.equal(lib.history.head(id), '')
  put('index.html', '<p>three</p>')
  assert.equal((await desk.show('rail-night', [])).undelivered_changes, true)
  await assert.rejects(desk.deliver(dir, {}), { code: 'TARGET_REQUIRED' })
  const three = await desk.deliver(dir, { to: 'rail-night', message: '第三版' })
  assert.deepEqual([three.ref, three.url], ['rail-night/v3', done.url])
  assert.equal((await desk.deliver(dir, { to: 'rail-night' })).created, false)
  assert.equal(hub.history.versions(id).at(-1)!.author, 'kyran/codex')
  const [listed] = lib.list(dir).artifacts
  assert.deepEqual(
    [listed.latest_ref, listed.server, listed.working_directory, listed.open_annotations],
    [undefined, url, dir, undefined],
  )
})

test('different Artifacts with the same site name never merge, even if a name is taken after preview', async (t) => {
  const { lib, hub, enrol, dir, put, url, machine, root } = await team(t)
  const { desk } = await enrol('kai', lib)
  put('index.md', 'mine')
  const one = await desk.deliver(dir, { name: 'dashboard', title: '商家收入' })
  await desk.share(one.id)
  const { desk: lin } = await enrol('lin', machine('lin'))
  const other = join(root, 'ads')
  cpSync(dir, other, { recursive: true })
  const ads = await lin.deliver(other, { name: 'dashboard', title: '广告收入' })
  await lin.share(ads.id, url, { yes: true })
  await assert.rejects(desk.share(one.id, url, { yes: true }), {
    code: 'NAME_TAKEN',
    message: /广告收入.*\/a\/dashboard/,
  })
  assert.equal(lib.catalog.find(one.id).remote, null)
  assert.equal((await desk.show(`${url}/a/dashboard`, [])).id, ads.id)
  await assert.rejects(desk.show('dashboard', []), { code: 'AMBIGUOUS', message: /商家收入[\s\S]*广告收入/ })
  assert.equal((await desk.show(one.id, [])).id, one.id)
  assert.equal((await desk.show(one.url, [])).id, one.id)
  const local = join(root, 'local')
  cpSync(dir, local, { recursive: true })
  await desk.deliver(local, { name: 'taken' })
  await assert.rejects(desk.share(one.id, url, { as: 'taken' }), { code: 'NAME_TAKEN' })
  await desk.share(one.id, url, { as: 'merchant-dashboard', yes: true })
  assert.equal(hub.catalog.find('dashboard').id, ads.id)
  assert.equal(hub.catalog.find('merchant-dashboard').id, one.id)
  const another = join(root, 'new')
  cpSync(dir, another, { recursive: true })
  await assert.rejects(desk.deliver(another, { name: 'dashboard' }), { code: 'NAME_TAKEN' })
})

test('a reused team name replaces only the obsolete pointer and never inherits a working directory', async (t) => {
  const { lib, hub, enrol, dir, put, url, machine, root } = await team(t)
  const { desk } = await enrol('kai', lib)
  const { desk: colleague } = await enrol('lin', machine('colleague'))
  put('index.md', 'prior')
  const prior = await desk.deliver(dir, { name: 'prior' })
  const shared = await desk.share(prior.id, url, { yes: true, as: 'dashboard' })
  const copy = join(root, 'other-checkout')
  cpSync(dir, copy, { recursive: true })
  await colleague.deliver(copy, { to: shared.url })
  const start = Date.now()
  let now = start
  t.mock.method(Date, 'now', () => now)
  hub.catalog.trash(prior.id, false)
  assert.throws(() => hub.deliver(dir, { name: 'dashboard' }), { code: 'NAME_TAKEN' })
  now += 30 * 86400000
  hub.clean()
  const second = hub.deliver(dir, { name: 'dashboard' })
  const replacement = await desk.show(shared.url, [])
  assert.equal(replacement.id, second.id)
  assert.equal(replacement.working_directory, null)
  assert.equal(lib.catalog.byDirectory(dir), undefined)
  assert.equal(lib.catalog.known(prior.id), undefined)
  const resumed = await colleague.deliver(copy, { to: `${shared.url}/v1` })
  assert.equal(resumed.id, second.id)
  assert.equal(resumed.created, false)
  hub.catalog.trash(second.id, false)
  now += 30 * 86400000
  hub.clean()
  const mine = await colleague.deliver(dir, { name: 'dashboard' })
  await colleague.share(mine.id, url, { yes: true })
  assert.equal((await colleague.show('dashboard', [])).id, mine.id)
  assert.equal((await desk.show(shared.url, [])).id, mine.id)
})

test('another machine inspects a snapshot and integrates the latest version before a changed delivery', async (t) => {
  const { lib, hub, dir, put, url, machine, enrol, root } = await team(t)
  const { desk: a } = await enrol('kyran', lib)
  const bStore = machine('design')
  const { desk: b } = await enrol('lin', bStore)
  put('index.html', 'one')
  put('video.bin', Buffer.alloc(2 * 1024 * 1024))
  const { id } = await a.deliver(dir, { name: 'night-review' })
  const shared = await a.share(id, url, { yes: true })
  const copy = join(root, 'other')
  cpSync(dir, copy, { recursive: true })
  writeFileSync(join(copy, 'notes.md'), 'test')
  await assert.rejects(b.deliver(copy, { to: shared.url }), { code: 'CONFLICT', message: /added {2}notes.md/ })
  assert.equal(bStore.catalog.find(id).directory, null)
  assert.equal(bStore.history.head(id), '')
  rmSync(join(copy, 'notes.md'))
  await assert.rejects(b.deliver(copy, { to: 'night-review/v99' }), { code: 'VERSION_NOT_FOUND' })
  assert.equal(bStore.catalog.find(id).directory, null)
  assert.equal((await b.deliver(copy, { to: 'night-review' })).created, false)
  const base = bStore.catalog.find(id).base
  assert.ok(base)
  assert.equal(bStore.catalog.find(id).directory, copy)
  put('product.md', 'new requirements')
  const blobs = t.mock.method(hub.history, 'storeBlob')
  const two = await a.deliver(dir, { to: 'night-review' })
  assert.deepEqual(
    blobs.mock.calls.map((c) => c.arguments[0].length),
    [16],
  )
  writeFileSync(join(copy, 'index.html'), 'modified in parallel')
  const retry = () => b.deliver(copy, { to: 'night-review' })
  await assert.rejects(retry(), {
    code: 'CONFLICT',
    message: /added {2}product.md[\s\S]+artiflux diff night-review\/v1 night-review\/v2/,
  })
  await b.diff('night-review/v1', two.ref)
  await b.feedback('night-review')
  const shown = await b.show('night-review/v1', ['index.html'])
  assert.equal(bStore.history.head(id), '')
  assert.equal(readFileSync(shown.files![0].snapshot_file, 'utf8'), 'one')
  rmSync(join(bStore.home, 'cache'), { recursive: true })
  assert.equal(bStore.catalog.find(id).base, base)
  await assert.rejects(retry(), { code: 'CONFLICT' })
  await assert.rejects(b.deliver(copy, { to: 'night-review/v1' }), { code: 'CONFLICT' })
  writeFileSync(join(copy, 'product.md'), 'new requirements')
  await assert.rejects(retry(), { code: 'CONFLICT' })
  const three = await b.deliver(copy, { to: `${two.url}/v2` })
  assert.equal(three.ref, 'night-review/v3')
  assert.equal(bStore.catalog.find(id).base, hub.history.head(id))
  rmSync(join(copy, 'video.bin'))
  const four = await retry()
  assert.deepEqual((await b.diff(three.ref, four.ref)).changes, { 'video.bin': 'deleted' })
  await assert.rejects(a.deliver(dir, { to: two.ref }), { code: 'CONFLICT' })
  const fresh = join(root, 'fresh')
  mkdirSync(fresh)
  writeFileSync(join(fresh, 'only.txt'), 'replacement')
  await assert.rejects(b.deliver(fresh, { to: 'night-review' }), {
    code: 'CONFLICT',
    message: /deleted {2}index.html/,
  })
  assert.equal(bStore.catalog.find(id).directory, copy)
  await assert.rejects(b.trash(id, false), { code: 'DENIED' })
  const head = hub.history.head(id)
  await a.trash(id, false)
  assert.equal(hub.history.head(id), head)
  assert.equal(lib.list('', { trash: true }).artifacts[0].id, id)
  assert.equal(hub.list('', { trash: true, account: 'lin' }).artifacts.length, 0)
  await assert.rejects(a.show(id, []), { code: 'NOT_FOUND' })
  await assert.rejects(a.deliver(dir, { to: id }), { code: 'NOT_FOUND' })
  assert.throws(() => lib.preview(dir), { code: 'NOT_FOUND' })
  await assert.rejects(a.share(id), { code: 'NOT_FOUND' })
  await assert.rejects(b.trash(shared.url, true), { code: 'DENIED' })
  bStore.catalog.logout(url)
  await assert.rejects(b.feedback(id), { code: 'UNKNOWN_SERVER' })
  assert.equal(bStore.catalog.find(id).directory, copy)
  hub.catalog.trash(id, true)
  assert.equal((await a.show(id, [])).working_directory, dir)
  assert.equal(lib.list('', { trash: true }).artifacts.length, 0)
  await a.trash(shared.url, false)
  await a.trash(id, true)
  assert.equal(lib.preview(dir).id, 'night-review')
  assert.ok(existsSync(dir))
})

test('a partial transfer stays closed, and a lost finish receipt does not re-import feedback', async (t) => {
  const { lib, hub, put, dir, enrol, url, stop, restart } = await team(t)
  const { desk } = await enrol('lin', lib)
  put('a', 'a')
  const { ref, id } = await desk.deliver(dir, { name: 'local-name' })
  for (const message of ['a', 'b', 'c']) annotate(lib, { ref, message })
  const share = () => desk.share(id, url, { as: 'team-name', yes: true })
  await stop()
  await assert.rejects(share(), { code: 'UNREACHABLE' })
  assert.equal(lib.catalog.find(id).remote, null)
  await restart()
  const fetch = globalThis.fetch
  let interrupt = '/remote/import'
  let count = 0
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname
    if (path === interrupt && path === '/remote/import' && ++count === 3) throw Error('disconnected')
    const response = await fetch(input, init)
    if (path === interrupt && path !== '/remote/import') throw Error('receipt lost')
    return response
  })
  await assert.rejects(share(), /disconnected/)
  assert.equal(lib.catalog.find(id).name, 'local-name')
  assert.equal(lib.catalog.find(id).directory, dir)
  assert.equal(lib.catalog.notes(id).length, 3)
  assert.equal(hub.catalog.notes(id).length, 2)
  assert.throws(() => feedback(hub, 'team-name'), { code: 'UNFINISHED' })
  assert.throws(() => annotate(lib, { ref, message: 'late' }), { code: 'UNFINISHED' })
  await assert.rejects(desk.trash(id, false), { code: 'UNFINISHED' })
  assert.equal(hub.list().artifacts.length, 0)
  interrupt = '/remote/finish'
  await assert.rejects(share(), /receipt lost/)
  assert.equal(lib.catalog.find(id).name, 'local-name')
  assert.deepEqual(
    feedback(hub, 'team-name/v1').annotations.map((n) => n.text),
    ['a', 'b', 'c'],
  )
  interrupt = ''
  await desk.login(url, hub.catalog.addToken('other-account'))
  await share()
  assert.equal(lib.catalog.find(id).base, hub.history.head(id))
  assert.equal(lib.catalog.find(id).name, 'team-name')
  assert.equal(hub.history.versions(id).length, 1)
  assert.equal(hub.catalog.notes(id).length, 3)
  interrupt = '/remote/deliver'
  put('a', 'b')
  await assert.rejects(desk.deliver(dir, { to: id }), /lost/)
  interrupt = ''
  assert.equal((await desk.deliver(dir, { to: id })).created, false)
  await stop()
  assert.equal(lib.list().artifacts[0].server, url)
  assert.equal(lib.preview(dir).views[0].path, 'a')
  await assert.rejects(desk.feedback(id), { code: 'UNREACHABLE' })
  put('other/report', 'my report')
  const local = await desk.deliver(join(dir, 'other'), { name: 'offline-report' })
  assert.equal((await desk.show(local.ref, [])).ref, local.ref)
})

test('listeners follow a first share by ID with no imported inputs and no duplicate sends', async (t) => {
  const { lib, put, dir, hub, enrol, url, machine } = await team(t)
  const { desk } = await enrol('kai', lib)
  const other = machine('other')
  const { desk: lin } = await enrol('lin', other)
  put('index.html', 'page')
  const { id, ref } = await desk.deliver(dir, { name: 'night-review' })
  complete(lib, { ref, request_id: 'f'.repeat(24), notes: [{ target: 'index.html', message: 'before' }] })
  const ready = Promise.withResolvers<void>()
  const first = desk.watch('night-review', { only: 'note', once: true, timeout: 6 }, ready.resolve).next()
  await ready.promise
  const continuousReady = Promise.withResolvers<void>()
  const continuous = desk.watch('night-review', { timeout: 6 }, continuousReady.resolve)
  const pending = continuous.next()
  await continuousReady.promise
  annotate(lib, { ref: 'night-review/note@1', message: 'just before sharing' }, 'web', true)
  const shared = await desk.share(id, url, { as: 'rail-night', yes: true })
  const secondReady = Promise.withResolvers<void>()
  const second = lin.watch(shared.url, { once: true, timeout: 6 }, secondReady.resolve).next()
  await secondReady.promise
  assert.equal(other.catalog.find(id).directory, null)
  assert.equal(other.history.head(id), '')
  await desk.annotate({ ref: 'rail-night/v1', message: 'CLI write' })
  complete(
    hub,
    { ref: 'rail-night/v1', request_id: 'd'.repeat(24), notes: [{ target: 'index.html', message: 'after' }] },
    'lin',
  )
  const received = await first
  assert.deepEqual(received, await second)
  assert.equal((await pending).value?.type, 'reply')
  assert.deepEqual(await continuous.next(), received)
  await continuous.return()
  assert.ok(received.value?.type === 'note')
  assert.equal(received.value.notes[0].note_ref, 'rail-night/note@3')
  assert.equal(received.value.notes[0].text, 'after')
})

test('a page that answers everything is not mistaken for the server', async (t) => {
  const { lib, dir, put, port, enrol, stop, url } = await team(t)
  const { desk } = await enrol('kyran', lib)
  put('index.html', 'one')
  const one = await desk.deliver(dir, { name: 'night-review' })
  annotate(lib, { ref: one.ref, message: '保留' })
  await stop()
  const portal = createServer((request, response) => {
    request.resume().on('end', () => response.setHeader('content-type', 'text/html').end('<h1>Sign in</h1>'))
  }).listen(port, '127.0.0.1')
  await once(portal, 'listening')
  t.after(() => portal.close())
  await assert.rejects(deviceToken(url), { code: 'UNREACHABLE' })
  await assert.rejects(desk.share(one.id, undefined, { yes: true }), { code: 'UNREACHABLE' })
  assert.equal(feedback(lib, one.ref).annotations.length, 1)
})

test('a link cannot make this machine trust its server or lose local work', async (t) => {
  const { lib, dir, put, url, enrol } = await team(t)
  const { desk } = await enrol('kyran', lib)
  put('index.html', 'one')
  const { ref, id: key } = await desk.deliver(dir, { name: 'night-review' })
  const [id] = ref.split('/v')
  await assert.rejects(desk.trash(`${url}/a/${id}`, false), { code: 'NOT_FOUND' })
  assert.equal(lib.history.versions(key).length, 1)

  await assert.rejects(desk.login(url, 'two\nlines'), { code: 'INVALID_TOKEN' })
  await assert.rejects(desk.feedback('https://unknown.example.com/a/night-review'), { code: 'UNKNOWN_SERVER' })
})

test('a shared server admits only its people, and signs for them', async (t) => {
  const { lib, dir, put, hub, url, enrol } = await team(t)
  const { desk, token } = await enrol('kyran.w', lib)
  put('index.html', '<p>secret</p>')
  const { ref } = await desk.deliver(dir, { name: 'night-review' })
  const id = lib.catalog.find('night-review').id
  await desk.share(id, undefined, { yes: true })
  const json = { origin: url, 'x-artiflux': 'review', 'content-type': 'application/json' }
  const get = (path: string, headers = {}) => fetch(url + path, { headers })
  const post = (path: string, body: unknown, headers = {}) =>
    fetch(url + path, { method: 'POST', body: JSON.stringify(body), headers })

  for (const path of [
    '/api/list',
    '/api/list/',
    '//api/list',
    '/api/me',
    `/api/revision?ref=${ref}`,
    `/remote/find?ref=${id}`,
  ])
    assert.ok([401, 404].includes((await get(path)).status), path)
  assert.equal((await get('/api/%6cist')).status, 401)
  assert.equal((await get('/api/list', { authorization: 'Bearer artiflux_wrong' })).status, 401)
  assert.equal((await get('/')).status, 200)
  assert.equal((await post('/api/annotations', { ref, message: 'x' }, json)).status, 401)
  assert.equal((await post('/api/login', { token }, { 'content-type': 'application/json' })).status, 403)
  assert.equal((await post('/api/login', { token: 'artiflux_wrong' }, json)).status, 401)

  const login = await post('/api/login', { token }, json)
  const [cookie] = login.headers.get('set-cookie')!.split(';')
  assert.match(login.headers.get('set-cookie')!, /HttpOnly/)
  assert.match(login.headers.get('set-cookie')!, /SameSite=Lax/)
  assert.doesNotMatch(cookie, new RegExp(token))
  assert.deepEqual(await (await get('/api/me', { cookie })).json(), {
    name: 'kyran.w',
    shared: true,
    servers: [],
    sso: false,
  })
  for (const forged of [cookie.replace('kyran.w', 'lin'), cookie.replace(/=\d+/, '=9999999999'), 'artiflux=1.a.b'])
    assert.equal((await get('/api/me', { cookie: forged })).status, 401, forged)

  // A session writes only from the page itself, and never reaches the routes meant for a CLI.
  const remark = { ref, request_id: 'e'.repeat(24), notes: [{ target: 'index.html', message: '可以了' }] }
  assert.equal(
    (await post('/api/complete', remark, { ...json, cookie, origin: 'https://evil.example' })).status,
    403,
  )
  assert.equal((await post('/api/complete', remark, { ...json, cookie })).status, 200)
  assert.equal(feedback(hub, ref).annotations[0].author, 'kyran.w')
  const other = await post('/api/login', { token: hub.catalog.addToken('mei') }, json)
  const mei = { cookie: other.headers.get('set-cookie')!.split(';')[0] }
  assert.equal((await post('/api/pin', { id, pinned: true }, { ...json, ...mei })).status, 200)
  const theirs = await (await get('/api/list', mei)).json()
  assert.equal(theirs.artifacts[0].manageable, false)
  assert.equal(theirs.artifacts[0].pinned, true)
  const mine = await (await get('/api/list', { cookie })).json()
  assert.equal(mine.artifacts[0].manageable, true)
  assert.equal(mine.artifacts[0].pinned, false)
  assert.equal((await post('/api/trash', { id, restore: false }, { ...json, ...mei })).status, 403)
  assert.equal((await post('/api/trash', { id, restore: false }, { ...json, cookie })).status, 200)
  assert.equal((await get(`/api/revision?ref=${ref}`, { cookie })).status, 404)
  assert.equal((await post('/api/trash', { id, restore: true }, { ...json, ...mei })).status, 403)
  assert.equal((await post('/api/trash', { id, restore: true }, { ...json, cookie })).status, 200)

  // Only the author of a note can change it.
  const note = annotate(hub, { ref, message: 'lin 的意见' }, 'lin')
  assert.equal((await post('/api/change', { ref: note.note_ref, message: 'x' }, { ...json, cookie })).status, 403)

  // Content needs the address from the review window, because the sandbox cannot present a session.
  const view = await (await get(`/api/revision?ref=${ref}`, { cookie })).json()
  assert.equal((await get(`${view.content}index.html`)).status, 200)
  assert.equal((await get(`/content/forged/index.html`, { cookie })).status, 403)
  assert.equal((await get(`${view.content.replace('@', '@0')}index.html`)).status, 403)

  // The machine that hosts the server keeps its own directories private.
  const draft = hub.preview(dir)
  assert.equal((await get(`/api/revision?ref=draft:${draft.id}`, { cookie })).status, 404)
  const seal = hub.catalog.seal(`content:draft-${draft.id}`)
  assert.equal((await get(`/content/draft-${draft.id}.${seal}/index.html`)).status, 404)

  // Revoking a token ends its sessions too. A new one for the same name does not revive them.
  hub.catalog.removeToken('kyran.w')
  hub.catalog.addToken('kyran.w')
  assert.equal((await get('/api/me', { cookie })).status, 401)
  await assert.rejects(desk.feedback(id), { code: 'UNAUTHORIZED' })

  hub.catalog.trash(id, false)
  assert.equal((await get(`${view.content}index.html`)).status, 404)
})

test('the server refuses histories that a delivery could not have written', async (t) => {
  const { lib, dir, put, hub, url, enrol } = await team(t)
  const { token } = await enrol('kyran', lib)
  put('index.html', 'one')
  const { id } = lib.deliver(dir, { name: 'night-review' })
  const remote = new Remote(url, token, 'codex')
  const git = (args: string[], input = '', env = {}) =>
    execFileSync('git', args, { input, env: { ...lib.history.env, GIT_AUTHOR_NAME: 'kyran/x', ...env } })
      .toString()
      .trim()
  const blob = git(['hash-object', '-w', '--stdin'], 'text')
  const tree = (rows: string) => git(['mktree'], rows)
  const commit = (tree: string, parents: string[] = [], env = {}) =>
    git(['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', 'x'], '', env)
  const send = (head: string) => remote.push({ id, name: 'night', title: null }, head, lib.history.pack(head))
  const plain = tree(`100644 blob ${blob}\tindex.html\n`)

  await assert.rejects(send(lib.history.head(id)), { code: 'DENIED' })
  await assert.rejects(send(commit(plain, [], { GIT_AUTHOR_NAME: 'lin' })), { code: 'DENIED' })
  await assert.rejects(send(commit(plain, [], { GIT_AUTHOR_NAME: 'kyranov/x' })), { code: 'DENIED' })
  for (const rows of [
    `120000 blob ${blob}\tleak\n`,
    `100755 blob ${blob}\trun.sh\n`,
    `100644 blob ${blob}\t.env\n`,
    `040000 tree ${plain}\tnode_modules\n`,
  ])
    await assert.rejects(send(commit(tree(rows))), { code: 'INVALID_PACK' }, rows)
  await assert.rejects(send(commit(git(['mktree']))), { code: 'INVALID_PACK' })
  // JavaScript has no date for this, so listing it would fail for everyone.
  await assert.rejects(send(commit(plain, [], { GIT_COMMITTER_DATE: '@99999999999999 +0000' })), {
    code: 'INVALID_PACK',
  })
  await assert.rejects(send(commit(plain, [], { GIT_AUTHOR_NAME: 'kyran' })), { code: 'DENIED' })
  const badViews = commit(tree(`100644 blob ${blob}\tartiflux.json\n100644 blob ${blob}\tindex.html\n`))
  await assert.rejects(send(commit(plain, [badViews])), { code: 'INVALID_VIEWS' })
  const base = commit(plain)
  const side = commit(plain, [], { GIT_COMMITTER_DATE: '@1 +0000' })
  await assert.rejects(send(commit(plain, [base, side])), { code: 'INVALID_PACK' })
  await assert.rejects(remote.push({ id, name: 'night', title: null }, 'a'.repeat(40), lib.history.pack(side)), {
    code: 'GIT_ERROR',
  })
  const garbage = await fetch(`${url}/remote/pack?id=${id}&name=x&head=${base}`, {
    method: 'POST',
    body: 'garbage',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(garbage.status, 400)
  assert.equal(hub.catalog.known(id), undefined)
  await send(base)
  assert.throws(() => hub.catalog.hosted(id), { code: 'UNFINISHED' })
  const result = {
    id: 'a'.repeat(24),
    target: 'index.html',
    key: 'size',
    payload: 10,
    author: 'web',
    created_at: new Date().toISOString(),
  }
  await assert.rejects(remote.import({ ref: id, notes: [], results: [result] }), { code: 'VERSION_REQUIRED' })
  assert.deepEqual(hub.catalog.results(id), [])
  await remote.import({
    ref: 'night/v1',
    notes: [
      {
        id: '5',
        positions: [],
        text: 'feedback',
        status: 'open',
        replies: [],
        author: 'web',
        created_at: result.created_at,
      },
    ],
    results: [],
  })
  await remote.finish(id, 0)
  assert.equal(hub.history.versions(id).length, 1)
  assert.equal(annotate(hub, { ref: 'night/v1', message: 'next' }).note_ref, 'night/note@6')
})

test('a public address turns on the login, and nothing else opens the service', () => {
  assert.deepEqual(config({}).listen, { host: '127.0.0.1', port: 4319 })
  assert.equal(config({}).shared, false)
  const hub = config({ ARTIFLUX_URL: 'https://art.example.com/', ARTIFLUX_HOST: '0.0.0.0', ARTIFLUX_PORT: '80' })
  assert.deepEqual(
    [hub.origin, hub.shared, hub.listen],
    ['https://art.example.com', true, { host: '0.0.0.0', port: 80 }],
  )
  assert.throws(() => config({ ARTIFLUX_HOST: '0.0.0.0' }), { code: 'INVALID_HOST' })
  for (const url of [
    'art.example.com',
    'ftp://art.example.com',
    'https://art.example.com/base',
    'https://a@b.example',
  ])
    assert.throws(() => config({ ARTIFLUX_URL: url }), { code: 'INVALID_URL' }, url)
})

test('the bundled CLI serves a team and works against it', async (t) => {
  const { root, dir, put } = workspace(t)
  const port = String(await freePort())
  const url = `http://127.0.0.1:${port}`
  const clean = { PATH: process.env.PATH, HOME: root }
  const host = { ...clean, ARTIFLUX_HOME: join(root, 'hub'), ARTIFLUX_PORT: port, ARTIFLUX_URL: url }
  const mine = {
    ...clean,
    ARTIFLUX_HOME: join(root, 'mine'),
    ARTIFLUX_AUTHOR: 'Claude Code',
    ARTIFLUX_HOST: '127.0.0.1',
  }
  const run = (env: NodeJS.ProcessEnv, args: string[], input = '') => {
    const { stdout, stderr } = spawnSync(process.execPath, [binary, ...args, '--json'], {
      env,
      input,
      encoding: 'utf8',
    })
    assert.equal(stderr, '')
    return JSON.parse(stdout)
  }
  const { token } = run(host, ['token', 'add', 'kyran'])
  assert.equal(run(host, ['token', 'add', 'kyran']).error.code, 'CONFLICT')
  assert.equal(run(host, ['token', 'add', 'a/b']).error.code, 'INVALID_NAME')
  assert.deepEqual(
    run(host, ['token', 'list']).tokens.map((row: { name: string }) => row.name),
    ['kyran'],
  )
  const server = spawn(process.execPath, [binary, 'serve', '--json'], { env: host })
  t.after(() => server.kill())
  assert.deepEqual(JSON.parse(String((await once(server.stdout, 'data'))[0])), { url, shared: true })

  assert.equal(run(mine, ['login', url, '--token'], 'artiflux_wrong').error.code, 'UNAUTHORIZED')
  assert.deepEqual(run(mine, ['login', url, '--token'], `${token}\n`), {
    url,
    signed_as: 'kyran/Claude Code',
  })
  assert.doesNotMatch(JSON.stringify(run(mine, ['login'])), new RegExp(token))
  put('review.md', '第一行\n第二行')
  const { ref, serving } = run(mine, ['deliver', dir, '--name', 'night-review'])
  assert.equal(serving, false)
  const [id] = ref.split('/v')
  assert.equal(run(mine, ['share', id]).shared, false)
  assert.equal(run(mine, ['share', id, '--yes']).shared, true)
  const note = run(mine, ['annotate', ref, 'review.md:2', '-m', '改这行'])
  assert.equal(run(mine, ['annotate', note.url]).annotations[0].author, 'kyran/Claude Code')
  put('review.md', '第一行\n改好了')
  const two = run(mine, ['deliver', dir, '--to', id, '-m', '改了第二行'])
  assert.deepEqual([two.serving, two.url], [true, `${url}/a/${id}`])
  assert.equal(run(mine, ['remove', id]).items[0].server, url)
  assert.deepEqual(run(mine, ['list']).artifacts, [])
  assert.equal(run(mine, ['list', '--trash']).artifacts[0].name, id)
  assert.equal(run(mine, ['restore', two.url]).items[0].deleted_at, null)
  assert.equal(run(mine, ['show', id]).ref, two.ref)
  run(mine, ['logout', new URL(url).host])
  assert.equal(run(mine, ['annotate', two.url]).error.code, 'UNKNOWN_SERVER')
})

test('a refused transfer releases the directory and a concurrent retry moves the history only once', async (t) => {
  const { lib, hub, dir, put, enrol, url } = await team(t)
  const { desk } = await enrol('kai', lib)
  put('index.md', 'mine')
  const { id, ref } = await desk.deliver(dir, { name: 'local-report' })
  const send = () => desk.share(id, url, { yes: true, as: 'rail-report' })
  const blocked = t.mock.method(hub.history, 'capacity', () => {
    throw new Problem('NO_SPACE', 'Disk full')
  })
  await assert.rejects(send(), { code: 'NO_SPACE' })
  blocked.mock.restore()
  const first = complete(lib, {
    ref,
    request_id: 'a'.repeat(24),
    notes: [
      { target: 'index.md', message: 'keep' },
      { target: 'index.md', message: 'remove' },
    ],
  })
  change(lib, first.notes[1], null)
  const [a, b] = await Promise.all([send(), send()])
  assert.deepEqual(a, b)
  assert.equal(hub.history.versions(id).length, 1)
  assert.equal(hub.catalog.notes(id).length, 1)
  assert.equal(lib.catalog.find(id).base, hub.history.head(id))
  assert.equal(annotate(hub, { ref: 'rail-report/v1', message: 'next' }).note_ref, 'rail-report/note@3')
  lib.catalog.logout(url)
  assert.deepEqual(await desk.share('rail-report'), a)
  await assert.rejects(desk.deliver(dir, { name: 'new-task' }), { code: 'CONFLICT', message: /rail-report/ })
})

test('only local work can be shared and unfinished transfers cannot be removed', async (t) => {
  const { lib, hub, dir, put, enrol, url } = await team(t)
  const { desk, token } = await enrol('kai', lib)
  put('memo.md', 'memo')
  const local = await desk.deliver(dir, { name: 'memo' })
  await assert.rejects(desk.deliver(dir, { to: 'memo/v2' }), { code: 'VERSION_NOT_FOUND' })
  const { id } = local
  const remote = new Remote(url, token, 'cli')
  const head = lib.history.sign(lib.history.versions(id), 'kai')
  await remote.push({ id, name: 'memo', title: null }, head, lib.history.pack(head))
  await assert.rejects(remote.trash(id, false), { code: 'UNFINISHED' })
  const admin = new Desk(hub, 'cli')
  await assert.rejects(admin.share('memo', undefined, { yes: true }), { code: 'NOT_PORTABLE' })
  await assert.rejects(admin.trash('memo', false), { code: 'UNFINISHED' })
  assert.ok(hub.history.head(id))
  assert.ok(lib.history.head(id))
  await desk.share(id, url, { yes: true })
  assert.equal(hub.catalog.hosted(id).name, 'memo')
})

test('low disk space refuses new Git objects but still allows feedback at either site', async (t) => {
  const { lib, hub, dir, put, enrol } = await team(t)
  const { desk } = await enrol('kai', lib)
  put('work.md', 'initial')
  const { ref, id } = await desk.deliver(dir, { name: 'report' })
  put('work.md', 'not stored')
  const [file] = lib.history.manifest(dir).files
  for (const site of [lib, hub]) {
    if (site === hub) await desk.share(id, undefined, { yes: true })
    const blocked = t.mock.method(site.history, 'capacity', () => {
      throw new Problem('NO_SPACE', 'Disk full')
    })
    await assert.rejects(desk.deliver(dir, { to: id }), { code: 'NO_SPACE' })
    assert.equal(spawnSync('git', ['cat-file', '-e', file.oid], { env: site.history.env }).status, 1)
    const { note_ref } = await desk.annotate({ ref, message: 'Please read' })
    assert.equal((await desk.feedback(note_ref)).annotations[0].text, 'Please read')
    blocked.mock.restore()
  }
})
test('managed work survives a share rename and a bad view cannot advance a team delivery', async (t) => {
  const { lib, home, hub, enrol, url } = await team(t)
  const { desk } = await enrol('owner', lib)
  const work = join(home, 'work', 'review')
  mkdirSync(work, { recursive: true })
  const config = join(work, 'artiflux.json')
  const views = [
    { title: '验收', path: 'report.md' },
    { title: '试用', path: 'index.html' },
  ]
  writeFileSync(config, JSON.stringify({ views }))
  writeFileSync(join(work, 'report.md'), 'report')
  writeFileSync(join(work, 'index.html'), 'prototype')
  const { id } = await desk.deliver(work, {})
  writeFileSync(join(work, 'report.md'), 'updated')
  await desk.deliver(work, {})
  const shared = await desk.share(id, url, { yes: true, as: 'rail-review' })
  const base = hub.history.head(id)
  assert.deepEqual((await desk.show('rail-review/v1', [])).views, views)
  writeFileSync(config, JSON.stringify({ views: [{ title: 'missing', path: 'missing.md' }] }))
  await assert.rejects(desk.deliver(work, {}), { code: 'INVALID_VIEWS' })
  assert.equal(hub.history.head(id), base)
  assert.equal(lib.catalog.find(id).base, base)
  rmSync(work, { recursive: true })
  assert.equal((await desk.show(id, [])).working_directory, work)
  assert.equal(readFileSync(join(work, 'report.md'), 'utf8'), 'updated')
  writeFileSync(config, JSON.stringify({ views: views.toReversed() }))
  const delivery = await desk.deliver(work, {})
  assert.equal(delivery.url, shared.url)
  assert.equal(delivery.ref, 'rail-review/v3')
  assert.deepEqual((await desk.show(id, [])).views, views.toReversed())
})

test('a Markdown image reaches watch and survives sharing with its original version', async (t) => {
  const { lib, dir, put, url, enrol } = await team(t)
  const { desk } = await enrol('kyran', lib)
  put('index.md', '![票面](art/ticket.svg)')
  put('art/ticket.svg', '<svg/>')
  const { ref, id } = await desk.deliver(dir, { name: 'tickets' })
  const position = {
    type: 'markdown_image' as const,
    image: 'art/ticket.svg',
    alt: '票面',
    line: 1,
    end_line: 1,
    column: 1,
  }
  const note = { target: 'index.md', message: 'check price', positions: [position] }
  const request = { ref, request_id: 'c'.repeat(24), notes: [note] }
  assert.throws(
    () =>
      complete(lib, { ...request, notes: [{ ...note, positions: [{ ...position, image: '../missing.png' }] }] }),
    { code: 'FILE_NOT_FOUND' },
  )
  const saved = complete(lib, request)
  const [input] = lib.catalog.inputs(id, 0).inputs
  assert.ok(input.type === 'note')
  assert.deepEqual(input.notes[0].positions, [position])
  assert.match(notice(input).join('\n'), /index\.md:1 +image art\/ticket\.svg/)
  assert.match(discussion(feedback(lib, ref)).join('\n'), /index\.md:1 +image art\/ticket\.svg/)
  await desk.share('tickets', url, { yes: true })
  put('index.md', 'updated')
  put('art/ticket.svg', '<svg>updated</svg>')
  await desk.deliver(dir, { to: 'tickets' })
  const [shared] = (await desk.feedback('tickets')).annotations
  assert.deepEqual(shared.positions, [position])
  const shown = await desk.show(saved.notes[0], [])
  assert.equal(shown.ref, ref)
  assert.equal(shown.screenshot_file, undefined)
  assert.deepEqual(
    shown.files?.map((f) => f.path),
    ['index.md', position.image],
  )
  assert.equal(readFileSync(shown.files![1].snapshot_file, 'utf8'), '<svg/>')
})

test('a shared canvas preserves its node references, PNG, page result and original files after v2', async (t) => {
  const { lib, dir, put, hub, url, enrol } = await team(t)
  const { desk } = await enrol('kyran', lib)
  cpSync('examples/night-canvas', dir, { recursive: true })
  const { ref, id } = await desk.deliver(dir, { name: 'rail' })
  const notes = complete(lib, {
    ref,
    request_id: '1'.repeat(24),
    notes: [
      {
        target: 'index.canvas',
        message: 'check both',
        positions: [
          {
            type: 'canvas_region',
            rect: { x: -160, y: 80, width: 460, height: 120 },
            nodes: [{ id: 'pair', page: { path: 'seats.html', hash: 'window' } }],
          },
        ],
        png: `data:image/png;base64,${png().toString('base64')}`,
      },
      {
        target: 'index.canvas',
        message: 'price',
        positions: [
          { type: 'element', node: { id: 'pair' }, selector: '#later', quote: '改乘', context: { passengers: 3 } },
        ],
      },
    ],
  })
  submitResult(lib, ref, 'seats.html', 'seat', { id: '4C' })
  const before = feedback(lib, ref)
  await desk.share('rail', url, { yes: true })
  assert.deepEqual(
    feedback(hub, 'rail/v1').annotations.map((n) => n.positions),
    before.annotations.map((n) => n.positions),
  )
  put('index.canvas', '{"nodes":[]}')
  const next = await desk.deliver(dir, { to: 'rail' })
  assert.equal(next.ref, 'rail/v2')
  const current = await desk.feedback('rail')
  assert.equal(current.results![0].target, 'seats.html')
  assert.equal(current.annotations.length, 2)
  const show = await desk.show(notes.notes[0], [])
  assert.equal(show.ref, ref)
  assert.deepEqual(show.positions, before.annotations[0].positions)
  assert.deepEqual(
    show.files?.map((f) => f.path),
    ['index.canvas', 'colors.svg', 'ticket.html', 'seats.html'],
  )
  assert.deepEqual(readFileSync(show.screenshot_file!), png())
  assert.equal(hub.history.versions(id).length, 2)
  await desk.annotate({ ref: notes.notes[1], action: 'resolve', message: 'Fixed in v2' })
  assert.equal((await desk.feedback('rail')).annotations.length, 1)
})
