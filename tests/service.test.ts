import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { type TestContext, test } from 'node:test'
import { promisify } from 'node:util'
import { Library } from '../src/app/library.ts'
import { serveLocal } from '../src/cli/service.ts'
import type { Instance } from '../src/server/auth.ts'
import { application } from '../src/server/server.ts'
import { freePort, workspace } from './support.ts'

async function service(t: TestContext) {
  const { root, home, dir, put } = workspace(t)
  const port = await freePort()
  const env = {
    ...process.env,
    ARTIFLUX_HOME: home,
    ARTIFLUX_PORT: String(port),
    ARTIFLUX_HOST: undefined,
    ARTIFLUX_URL: undefined,
  }
  const address = `http://127.0.0.1:${port}`
  const binary = resolve('dist/cli.js')
  const run = async (args: string[], path = binary, homeDir = home) => {
    const out = await promisify(execFile)(process.execPath, [path, ...args, '--json'], {
      env: { ...env, ARTIFLUX_HOME: homeDir },
    })
    return JSON.parse(out.stdout)
  }
  const instance = async (): Promise<Instance> => (await (await fetch(`${address}/api/me`)).json()).instance
  put('index.html', 'one')
  return { root, home, dir, put, port, binary, env, run, instance }
}

test('concurrent launchers reuse one instance and an upgraded CLI only replaces its own background server', async (t) => {
  const { root, home, dir, run, binary, instance } = await service(t)
  const preview = ['preview', dir]
  const other = join(root, 'other')
  try {
    const receipts = await Promise.all([
      run(preview),
      run(preview),
      run(['deliver', dir, '--name', 'night-review']),
    ])
    for (const receipt of receipts) assert.equal(receipt.serving, true)
    const first = await instance()
    assert.equal(first.local, true)
    assert.ok(first.automatic)
    assert.ok(existsSync(join(home, 'serve.log')))
    assert.equal((await run(preview)).serving, true)
    assert.equal((await run(['stop'], binary, other)).stopped, false)
    assert.equal((await run(preview, binary, other)).serving, false)
    assert.equal((await instance()).pid, first.pid)
    const dist = join(root, 'installation')
    mkdirSync(dist)
    const upgraded = join(dist, 'cli.js')
    copyFileSync(binary, upgraded)
    appendFileSync(upgraded, '\n')
    symlinkSync(resolve('dist/web'), join(dist, 'web'), 'dir')
    const replacements = await Promise.all([run(preview, upgraded), run(preview, upgraded)])
    for (const replacement of replacements) assert.equal(replacement.serving, true)
    const second = await instance()
    assert.notEqual(second.pid, first.pid)
    assert.notEqual(second.build, first.build)
    assert.equal((await run(['stop'])).stopped, true)
    await assert.rejects(instance())
  } finally {
    await run(['stop'])
  }
})

test('reloading a delivered page picks up the annotation bridge from the current web build', async (t) => {
  const { root, lib, dir, put } = workspace(t)
  put('index.html', '<p>1A</p>')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const bridge = join(root, 'bridge.js')
  writeFileSync(bridge, 'first()')
  const app = application(lib, { web: root })
  t.after(app.close)
  const request = (path: string) => app.fetch(new Request(lib.origin + path))
  const { content } = await (await request(`/api/revision?ref=${ref}`)).json()
  const page = async () => (await request(`${content}index.html`)).text()
  assert.equal(await page(), '<script>first()</script><p>1A</p>')
  writeFileSync(bridge, 'second()')
  assert.equal(await page(), '<script>second()</script><p>1A</p>')
})

test('foreground serve remains under user control', async (t) => {
  const { dir, binary, env, run, instance } = await service(t)
  const manual = spawn(process.execPath, [binary, 'serve'], { env })
  const end = once(manual, 'exit')
  try {
    await once(manual.stdout, 'data')
    assert.equal((await instance()).automatic, false)
    assert.equal((await run(['preview', dir])).serving, true)
    assert.equal((await run(['stop'])).stopped, false)
    assert.equal((await instance()).pid, manual.pid)
  } finally {
    manual.kill()
    await end
  }
})

test('the CLI recognizes a manually exposed service without exposing team logins or sharing to its visitors', async (t) => {
  const { home } = workspace(t)
  const origin = 'http://192.0.2.1:4319'
  const lib = new Library({ home, origin })
  const app = application(lib)
  try {
    t.mock.property(process, 'env', { ...process.env, ARTIFLUX_HOST: '192.0.2.1' })
    lib.catalog.login('https://team.example.com', 'token', 'lin')
    t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => app.fetch(new Request(url, init)))
    const me = await (await fetch(`${origin}/api/me`)).json()
    assert.deepEqual(me.servers, [])
    assert.equal(me.instance?.home, undefined)
    const res = await fetch(`${origin}/api/share`, {
      method: 'POST',
      headers: { origin, 'X-Artiflux': 'review', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'night-review', server: 'https://team.example.com', yes: true }),
    })
    assert.equal(res.status, 403)
    assert.equal(await serveLocal(lib), true)
  } finally {
    app.close()
    lib.close()
  }
})

test('a busy port leaves all local commands usable without a web server', async (t) => {
  const { dir, port, put, run } = await service(t)
  const busy = createServer((_, res) => res.end('other service')).listen(port, '127.0.0.1')
  await once(busy, 'listening')
  try {
    const one = await run(['deliver', dir, '--name', 'night-review'])
    assert.equal(one.serving, false)
    assert.equal((await run(['preview', dir])).serving, false)
    put('index.html', 'two')
    const two = await run(['deliver', dir])
    assert.equal(two.ref, 'night-review/v2')
    assert.equal((await run(['list'])).artifacts.length, 1)
    assert.equal((await run(['show', one.ref])).id, one.id)
    assert.equal((await run(['diff', one.ref, two.ref])).changes['index.html'], 'modified')
    assert.equal((await run(['annotate', two.ref, '-m', 'offline'])).note_ref, 'night-review/note@1')
  } finally {
    busy.close()
    busy.closeAllConnections()
  }
})
