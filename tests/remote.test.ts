import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, join as join_, resolve } from 'node:path'
import { type TestContext, test } from 'node:test'
import { annotate, confirmResult, feedback } from '../src/app/annotations.ts'
import { Desk } from '../src/app/desk.ts'
import { config, Library } from '../src/app/library.ts'
import { Remote } from '../src/app/remote.ts'
import { createAppServer } from '../src/server/server.ts'
import { workspace } from './support.ts'

const binary = resolve('dist/cli.js')

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  await once(probe, 'close')
  return port
}

/** A shared server, and people with their own stores on their own machines. */
async function team(t: TestContext) {
  const local = workspace(t)
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const hub = new Library({ home: join(local.root, 'hub'), origin: url, shared: true })
  const listen = async () => {
    const server = createAppServer(hub, resolve('dist/web')).listen(port, '127.0.0.1')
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
    await desk.addServer('team', url, token)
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
  return { ...local, hub, url, port, join: enrol, machine, stop, restart }
}

const png = () => {
  const image = Buffer.alloc(24)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(image)
  image.write('IHDR', 12, 'ascii')
  image.writeUInt32BE(3, 16)
  image.writeUInt32BE(2, 20)
  return image
}

test('publishing moves the whole history and discussion, and every command follows it', async (t) => {
  const { lib, dir, put, hub, url, join } = await team(t)
  const { desk } = await join('kyran', lib)
  put('index.html', '<p>one</p>')
  put('assets/a.css', 'p{}')
  put('old.txt', 'dropped later')
  const one = await desk.deliver(dir, { message: '第一版\n\n说明' })
  const [id] = one.ref.split('@')
  const area = { x: 0, y: 0, width: 1, height: 1 }
  const shot = annotate(
    lib,
    { ref: one.ref, target: 'index.html', message: '太暗', positions: [{ type: 'region', rect: area }] },
    png(),
  )
  await desk.annotate({ ref: shot.note_ref, action: 'resolve', message: '已提亮' })
  put('index.html', '<p>two</p>')
  rmSync(join_(dir, 'old.txt'))
  const two = await desk.deliver(dir, {})
  const open = annotate(lib, { ref: two.ref, message: '还差一点' })
  confirmResult(lib, two.ref, 'index.html', 'choice', { ok: false })
  const before = lib.history.versions(id)

  const plan = await desk.publish(id, undefined, false)
  assert.deepEqual(
    [plan.published, plan.versions, plan.annotations, plan.files],
    [false, 2, 2, ['assets/a.css', 'index.html', 'old.txt']],
  )
  assert.deepEqual(hub.list().artifacts, [])
  const done = await desk.publish(id, 'team', true)
  assert.equal(done.url, `${url}/a/${id}`)
  // Finishing twice is harmless.
  await desk.publish(id, 'team', true)

  const after = hub.history.versions(id)
  assert.deepEqual(
    after.map(({ message, created_at }) => ({ message, created_at })),
    before.map(({ message, created_at }) => ({ message, created_at })),
  )
  assert.deepEqual(new Set(after.map((v) => v.author)), new Set(['kyran/codex']))
  const old = feedback(hub, one.ref)
  assert.equal(old.annotations[0].author, 'kyran')
  assert.deepEqual(
    old.annotations[0].replies.map((r) => [r.action, r.author, r.text]),
    [['resolve', 'kyran/codex', '已提亮']],
  )
  assert.deepEqual(old.annotations[0].screenshot, { width: 3, height: 2 })
  assert.deepEqual(Buffer.from(hub.catalog.screenshot(shot.id)), png())
  assert.deepEqual(feedback(hub, two.ref).results?.[0].payload, { ok: false })

  // Nothing about the discussion stays behind, and this store refuses to start another one.
  assert.deepEqual(lib.catalog.notes(id), [])
  assert.throws(() => annotate(lib, { ref: two.ref, message: 'x' }), { code: 'PUBLISHED' })
  assert.throws(() => lib.catalog.create(id, before[1].commit, { positions: [] }, 'x', 'cli'), {
    code: 'PUBLISHED',
  })

  // The same short references now reach the server.
  assert.equal((await desk.feedback(id)).annotations[0].note_ref, open.note_ref)
  const answer = await desk.annotate({ ref: open.note_ref, message: '在改' })
  assert.ok(answer.url.startsWith(url))
  assert.equal(feedback(hub, open.note_ref).annotations[0].replies[0].author, 'kyran/codex')
  const shown = await desk.show(shot.note_ref, [])
  assert.deepEqual(readFileSync(shown.screenshot_file!), png())
  assert.equal(readFileSync(shown.files![0].snapshot_file, 'utf8'), '<p>one</p>')
  assert.ok(shown.url.startsWith(url))
  assert.deepEqual((await desk.diff(one.ref, two.ref)).changes, {
    'index.html': 'modified',
    'old.txt': 'deleted',
  })
  put('index.html', '<p>three</p>')
  assert.equal((await desk.show(id, [])).undelivered_changes, true)
  const three = await desk.deliver(dir, { message: '第三版' })
  assert.deepEqual([three.ref, three.url], [`${id}@3`, `${url}/a/${id}/3`])
  assert.equal((await desk.deliver(dir, {})).created, false)
  assert.equal(hub.history.versions(id).at(-1)!.author, 'kyran/codex')
  // The server knows no directories, so this store has to translate them.
  const [listed, ...rest] = (await desk.list(dir)).artifacts
  assert.deepEqual(rest, [])
  assert.deepEqual(
    [listed.latest_ref, 'server' in listed && listed.server, listed.working_directory],
    [three.ref, 'team', lib.catalog.find(id).directory],
  )
  // The server signs this agent as kyran/codex, so its own notes there need no answer from it.
  await desk.annotate({ ref: three.ref, message: '自己留的说明' })
  const waiting = desk.wait(three.ref, 20)
  annotate(hub, { ref: three.ref, message: '为什么改成三？' }, undefined, 'lin')
  assert.deepEqual(
    (await waiting).annotations.map((n) => n.author),
    ['lin'],
  )
})

test('another machine continues from the link, and nobody silently overwrites a newer delivery', async (t) => {
  const { lib, root, dir, put, hub, url, join: enrol, machine } = await team(t)
  const { desk } = await enrol('kyran', lib)
  put('index.html', 'one')
  const [id] = (await desk.deliver(dir, {})).ref.split('@')
  await desk.publish(id, 'team', true)

  const other = machine('laptop')
  const link = `${url}/a/${id}`
  await assert.rejects(new Desk(other, 'cli').feedback(link), { code: 'UNKNOWN_SERVER' })
  const { desk: lin } = await enrol('lin', other)
  await assert.rejects(lin.feedback(id), { code: 'NOT_FOUND' })
  const note = await lin.annotate({ ref: `${link}/1?file=index.html`, message: '看看这里' })
  assert.equal(feedback(hub, note.note_ref).annotations[0].target, 'index.html')
  const shown = await lin.show(`${link}/1`, ['index.html'])
  assert.equal(readFileSync(shown.files![0].snapshot_file, 'utf8'), 'one')

  const copy = join(root, 'copy')
  mkdirSync(copy)
  writeFileSync(join(copy, 'index.html'), 'from lin')
  const two = await lin.deliver(copy, { to: link })
  assert.equal(two.ref, `${id}@2`)
  assert.equal(hub.history.versions(id)[1].author, 'lin/codex')

  put('index.html', 'from kyran')
  await assert.rejects(desk.deliver(dir, {}), { code: 'CONFLICT', message: /lin\/codex delivered .*@2/ })
  assert.equal(hub.history.versions(id).length, 2)
  assert.deepEqual((await desk.diff(`${id}@1`, `${id}@2`)).changes, { 'index.html': 'modified' })
  assert.equal((await desk.deliver(dir, {})).ref, `${id}@3`)

  // Only whoever published it can take it down. The other copy cleans up after itself.
  await assert.rejects(lin.remove(id), { code: 'DENIED' })
  await desk.remove(id)
  assert.throws(() => hub.catalog.find(id), { code: 'NOT_FOUND' })
  assert.equal(hub.history.head(id), '')
  await lin.remove(id)
  assert.equal(other.catalog.known(id), undefined)
})

test('an interrupted move or a lost receipt is finished by repeating the command', async (t) => {
  const { lib, dir, put, hub, join, stop, restart } = await team(t)
  const { desk } = await join('kyran', lib)
  put('index.html', 'one')
  const one = await desk.deliver(dir, {})
  const [id] = one.ref.split('@')
  for (const message of ['a', 'b', 'c']) annotate(lib, { ref: one.ref, message })

  await stop()
  await assert.rejects(desk.publish(id, 'team', true), { code: 'UNREACHABLE' })
  assert.equal(lib.catalog.find(id).remote, null)
  await restart()

  const real = Remote.prototype
  const { push } = real
  // The server took the history, but its answer never arrived.
  real.push = async function (this: Remote, ...args) {
    await push.apply(this, args)
    throw Error('lost')
  }
  await assert.rejects(desk.publish(id, 'team', true), /lost/)
  real.push = push
  assert.equal(lib.catalog.find(id).remote, null)
  // This store is still the home, so work can go on before the second attempt.
  put('index.html', 'two')
  await desk.deliver(dir, {})

  const importing = hub.catalog.import
  let calls = 0
  hub.catalog.import = function (...args) {
    if (++calls === 3) throw Error('disk full')
    return importing.apply(this, args)
  }
  const { error } = console
  console.error = () => {}
  await assert.rejects(desk.publish(id, 'team', true), { code: 'FAILED' })
  console.error = error
  hub.catalog.import = importing
  assert.equal(lib.catalog.notes(id).length, 3)
  // Nobody should mistake the missing notes for none.
  await assert.rejects(desk.feedback(id), { code: 'UNFINISHED' })
  await assert.rejects(desk.deliver(dir, {}), { code: 'UNFINISHED' })
  await desk.publish(id, 'team', true)
  assert.equal(lib.catalog.notes(id).length, 0)
  assert.deepEqual(
    feedback(hub, one.ref).annotations.map((n) => n.text),
    ['a', 'b', 'c'],
  )
  assert.equal(hub.history.versions(id).length, 2)

  put('index.html', 'three')
  real.push = async function (this: Remote, ...args) {
    await push.apply(this, args)
    throw Error('lost')
  }
  await assert.rejects(desk.deliver(dir, {}), /lost/)
  real.push = push
  const again = await desk.deliver(dir, {})
  assert.deepEqual([again.ref, again.created], [`${id}@3`, false])

  await stop()
  put('index.html', 'four')
  await assert.rejects(desk.deliver(dir, {}), { code: 'UNREACHABLE' })
  assert.equal(lib.history.versions(id).length, 3)
  const { artifacts, unreachable } = await desk.list()
  assert.deepEqual([artifacts, unreachable?.[0].server], [[], 'team'])
  const waiting = desk.wait(`${id}@3`, 20).catch((e) => e)
  await restart()
  annotate(hub, { ref: `${id}@3`, message: '恢复了' }, undefined, 'lin')
  assert.ok(await waiting)
})

test('simultaneous commands leave an artifact with exactly one home', async (t) => {
  const { lib, dir, put, hub, join, machine } = await team(t)
  const { desk } = await join('kyran', lib)
  put('index.html', 'one')
  const one = await desk.deliver(dir, {})
  const [id] = one.ref.split('@')
  annotate(lib, { ref: one.ref, message: '保留' })
  // Another process on the same store.
  const same = new Library({ home: lib.home, origin: lib.origin })
  t.after(() => same.close())
  await Promise.all([desk.publish(id, 'team', true), new Desk(same, 'codex').publish(id, 'team', true)])
  assert.ok(lib.catalog.find(id).remote)
  assert.deepEqual(
    feedback(hub, one.ref).annotations.map((n) => n.text),
    ['保留'],
  )
  put('index.html', 'two')
  assert.equal((await desk.deliver(dir, {})).ref, `${id}@2`)

  const reader = machine('reader')
  const { desk: lin } = await join('lin', reader)
  const link = `${lib.catalog.find(id).remote}/a/${id}`
  const views = await Promise.all([1, 2, 3, 4].map(() => lin.show(link, [])))
  assert.deepEqual(new Set(views.map((v) => v.latest_ref)), new Set([`${id}@2`]))

  // A delivery that began before the move must not land on the copy afterwards.
  const { prepare } = lib.history
  put('local/index.html', 'x')
  const other = lib.deliver(join_(dir, 'local'))
  const [late] = other.ref.split('@')
  put('local/index.html', 'y')
  lib.history.prepare = function (...args) {
    const next = prepare.apply(this, args)
    same.catalog.bind(late, link, () => {})
    return next
  }
  assert.throws(() => lib.deliver(join_(dir, 'local')), { code: 'PUBLISHED' })
  assert.equal(lib.history.versions(late).length, 1)
})

test('repeating publish recovers from a server that moved on or forgot', async (t) => {
  const { lib, dir, put, hub, url, join, machine } = await team(t)
  const { desk } = await join('kyran', lib)
  const { desk: lin } = await join('lin', machine('laptop'))
  put('index.html', 'one')
  const one = await desk.deliver(dir, {})
  const [id] = one.ref.split('@')
  confirmResult(lib, one.ref, 'index.html', 'choice', 'older')
  const { bind } = lib.catalog
  lib.catalog.bind = () => {
    throw Error('killed')
  }
  await assert.rejects(desk.publish(id, 'team', true), /killed/)
  lib.catalog.bind = bind
  const copy = join_(dir, 'copy')
  put('copy/index.html', 'from lin')
  await lin.deliver(copy, { to: `${url}/a/${id}` })
  confirmResult(hub, one.ref, 'index.html', 'choice', 'newer', undefined, 'lin')
  await desk.publish(id, 'team', true)
  assert.equal(lib.history.versions(id).length, 2)
  // The older answer arrives late and stays the older one.
  assert.equal(feedback(hub, one.ref).results?.[0].payload, 'newer')

  hub.remove(id)
  await assert.rejects(desk.show(id, []), { code: 'NOT_FOUND' })
  await desk.publish(id, 'team', true)
  assert.equal((await desk.show(id, [])).latest_ref, `${id}@2`)
  put('index.html', 'three')
  assert.equal((await desk.deliver(dir, {})).ref, `${id}@3`)

  // Without its server, only the copy is left to remove.
  lib.catalog.removeRemote('team')
  assert.equal((await desk.remove(id)).removed_from, 'this store')
  assert.ok(hub.catalog.known(id))
})

test('a page that answers everything is not mistaken for the server', async (t) => {
  const { lib, dir, put, port, join, stop } = await team(t)
  const { desk } = await join('kyran', lib)
  put('index.html', 'one')
  const one = await desk.deliver(dir, {})
  annotate(lib, { ref: one.ref, message: '保留' })
  await stop()
  const portal = createServer((request, response) => {
    request.resume().on('end', () => response.setHeader('content-type', 'text/html').end('<h1>Sign in</h1>'))
  }).listen(port, '127.0.0.1')
  await once(portal, 'listening')
  t.after(() => portal.close())
  await assert.rejects(desk.publish(one.ref.split('@')[0], 'team', true), { code: 'UNREACHABLE' })
  assert.equal(feedback(lib, one.ref).annotations.length, 1)
})

test('a link cannot make this machine trust its server or lose local work', async (t) => {
  const { lib, root, dir, put, hub, url, join } = await team(t)
  const { desk } = await join('kyran', lib)
  put('index.html', 'one')
  const { ref } = await desk.deliver(dir, {})
  const [id] = ref.split('@')
  await assert.rejects(desk.remove(`${url}/a/${id}`), { code: 'NOT_FOUND' })
  assert.equal(lib.history.versions(id).length, 1)

  const victim = join_(root, 'victim')
  writeFileSync(victim, 'precious')
  hub.history.head = () => `--output=${victim}`
  hub.catalog.register(dir)
  await assert.rejects(desk.show(`${url}/a/${hub.catalog.register(dir).id}`, []), { code: 'INVALID_COMMIT' })
  assert.equal(readFileSync(victim, 'utf8'), 'precious')
  await assert.rejects(desk.addServer('x', url, 'two\nlines'), { code: 'INVALID_TOKEN' })
})

test('a shared server admits only its people, and signs for them', async (t) => {
  const { lib, dir, put, hub, url, join } = await team(t)
  const { desk, token } = await join('kyran.w', lib)
  put('index.html', '<p>secret</p>')
  const { ref } = await desk.deliver(dir, {})
  const [id] = ref.split('@')
  await desk.publish(id, 'team', true)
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
    `/remote/pack/${id}`,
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
  const remark = { ref, message: '可以了' }
  assert.equal(
    (await post('/api/annotations', remark, { ...json, cookie, origin: 'https://evil.example' })).status,
    403,
  )
  assert.equal((await post('/api/annotations', remark, { ...json, cookie })).status, 200)
  assert.equal(feedback(hub, ref).annotations[0].author, 'kyran.w')
  assert.equal((await post('/remote/remove', { id }, { ...json, cookie })).status, 401)

  // Only the author of a note can change it.
  const note = annotate(hub, { ref, message: 'lin 的意见' }, undefined, 'lin')
  assert.equal((await post('/api/change', { ref: note.note_ref, message: 'x' }, { ...json, cookie })).status, 403)

  // Content needs the address from the review window, because the sandbox cannot present a session.
  const view = await (await get(`/api/revision?ref=${ref}`, { cookie })).json()
  assert.equal((await get(`${view.content}index.html`)).status, 200)
  assert.equal((await get(`/content/${ref}/index.html`, { cookie })).status, 403)
  assert.equal((await get(`${view.content.replace('@', '@0')}index.html`)).status, 403)

  // The machine that hosts the server keeps its own directories private.
  const draft = hub.preview(dir)
  assert.equal((await get(`/api/revision?ref=draft-${draft.id}`, { cookie })).status, 404)
  const seal = hub.catalog.seal(`content:draft-${draft.id}`)
  assert.equal((await get(`/content/draft-${draft.id}.${seal}/index.html`)).status, 404)

  // Revoking a token ends its sessions too. A new one for the same name does not revive them.
  hub.catalog.removeToken('kyran.w')
  hub.catalog.addToken('kyran.w')
  assert.equal((await get('/api/me', { cookie })).status, 401)
  await assert.rejects(desk.feedback(id), { code: 'UNAUTHORIZED' })

  hub.remove(id)
  assert.equal((await get(`${view.content}index.html`)).status, 404)
})

test('the server refuses histories that a delivery could not have written', async (t) => {
  const { lib, dir, put, hub, url, join } = await team(t)
  const { token } = await join('kyran', lib)
  put('index.html', 'one')
  const { ref } = lib.deliver(dir)
  const [id] = ref.split('@')
  const remote = new Remote(url, token, 'codex')
  const git = (args: string[], input = '', env = {}) =>
    execFileSync('git', args, { input, env: { ...lib.history.env, GIT_AUTHOR_NAME: 'kyran/x', ...env } })
      .toString()
      .trim()
  const blob = git(['hash-object', '-w', '--stdin'], 'text')
  const tree = (rows: string) => git(['mktree'], rows)
  const commit = (tree: string, parents: string[] = [], env = {}) =>
    git(['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', 'x'], '', env)
  const send = (head: string, base = '') =>
    remote.push(id, { name: 'night', head, base }, lib.history.pack(head, base))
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
  const base = commit(plain)
  const side = commit(plain, [], { GIT_COMMITTER_DATE: '@1 +0000' })
  await assert.rejects(send(commit(plain, [base, side])), { code: 'INVALID_PACK' })
  const absent = { name: 'night', head: 'a'.repeat(40), base: '' }
  await assert.rejects(remote.push(id, absent, lib.history.pack(side, '')), { code: 'GIT_ERROR' })
  const garbage = await fetch(`${url}/remote/pack/${id}?name=x&head=${base}&base=`, {
    method: 'POST',
    body: 'garbage',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(garbage.status, 400)
  assert.equal(hub.catalog.known(id), undefined)

  await send(base)
  const next = commit(plain, [base], { GIT_COMMITTER_DATE: '@2 +0000' })
  await assert.rejects(send(next), { code: 'CONFLICT' })
  await send(next, base)
  await send(next, base)
  await assert.rejects(send(commit(plain, [base]), base), { code: 'CONFLICT' })
  assert.equal(hub.history.versions(id).length, 2)
})

test('a copy that the server no longer recognizes yields to the server', async (t) => {
  const { lib, dir, put, hub, join } = await team(t)
  const { desk } = await join('kyran', lib)
  put('index.html', 'one')
  const [id] = (await desk.deliver(dir, {})).ref.split('@')
  await desk.publish(id, 'team', true)
  const kept = hub.history.head(id)
  put('index.html', 'two')
  await desk.deliver(dir, {})
  // Restored from a backup taken before the second delivery.
  hub.history.advance(id, kept, hub.history.head(id))
  assert.equal((await desk.show(id, [])).latest_ref, `${id}@1`)
  assert.equal((await desk.deliver(dir, {})).ref, `${id}@2`)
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

  assert.equal(run(mine, ['remote', 'add', 'team', url], 'artiflux_wrong').error.code, 'UNAUTHORIZED')
  assert.deepEqual(run(mine, ['remote', 'add', 'team', url], `${token}\n`), {
    name: 'team',
    url,
    signed_as: 'kyran/Claude Code',
  })
  assert.doesNotMatch(JSON.stringify(run(mine, ['remote', 'list'])), new RegExp(token))
  put('review.md', '第一行\n第二行')
  const { ref, serving } = run(mine, ['deliver', dir])
  assert.equal(serving, false)
  const [id] = ref.split('@')
  assert.equal(run(mine, ['publish', id]).published, false)
  assert.equal(run(mine, ['publish', id, '--yes']).published, true)
  const note = run(mine, ['annotate', ref, 'review.md:2', '-m', '改这行'])
  assert.equal(run(mine, ['annotate', note.url]).annotations[0].author, 'kyran/Claude Code')
  put('review.md', '第一行\n改好了')
  const two = run(mine, ['deliver', dir, '-m', '改了第二行'])
  assert.deepEqual([two.serving, two.url], [true, `${url}/a/${id}/2`])
  assert.deepEqual(run(mine, ['annotate', id, '--wait', '1']).annotations, [])
  assert.equal(run(mine, ['remove', id]).removed_from, url)
  assert.deepEqual(run(mine, ['list']).artifacts, [])
  run(mine, ['remote', 'remove', 'team'])
  assert.equal(run(mine, ['annotate', two.url]).error.code, 'UNKNOWN_SERVER')
})
