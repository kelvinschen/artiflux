import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { feedback } from '../src/app/annotations.ts'
import { Library } from '../src/app/library.ts'
import { createAppServer } from '../src/server/server.ts'
import { workspace } from './support.ts'

const binary = resolve('dist/cli.js')

function cli(home: string, ...args: string[]) {
  const res = spawnSync(process.execPath, [binary, ...args, '--json'], {
    env: { ...process.env, ARTIFLUX_HOME: home, ARTIFLUX_PORT: '4317', ARTIFLUX_HOST: '127.0.0.1' },
    encoding: 'utf8',
  })
  assert.equal(res.stderr, '')
  const result = JSON.parse(res.stdout)
  assert.equal(res.status, result.error ? (result.error.code === 'USAGE' ? 2 : 1) : 0, res.stdout)
  return result
}

test('the distributed CLI carries the complete agent guide and its topics', (t) => {
  const { root } = workspace(t)
  const install = join(root, 'installation')
  cpSync('dist', install, { recursive: true })
  const home = join(root, 'not-created')
  const read = (...args: string[]) =>
    spawnSync(process.execPath, [join(install, 'cli.js'), 'skill', ...args], {
      cwd: root,
      env: { ...process.env, ARTIFLUX_HOME: home },
      encoding: 'utf8',
    })
  const source = 'src/cli/skills/artiflux'
  const guide = read().stdout
  assert.equal(guide, readFileSync(join(source, 'SKILL.md'), 'utf8'))
  for (const name of readdirSync(join(source, 'references'))) {
    const path = `references/${name}`
    assert.ok(guide.includes(`artiflux skill read ${path}`))
    assert.equal(read('read', path).stdout, readFileSync(join(source, path), 'utf8'))
  }
  assert.equal(read('read', '../../cli.js').status, 1)
  assert.equal(existsSync(home), false)
})

test('help and invalid commands need no database or web service', (t) => {
  const { root, dir, put } = workspace(t)
  const home = join(root, 'not-created')
  const env = { ...process.env, ARTIFLUX_HOME: home, ARTIFLUX_HOST: '127.0.0.1' }
  const run = (...args: string[]) => spawnSync(process.execPath, [binary, ...args], { env, encoding: 'utf8' })
  put('review.md', 'pending')
  assert.match(run('--help').stdout, /deliver/)
  assert.match(run('annotate', '--help').stdout, /--reopen/)
  assert.equal(cli(home, 'list', 'one', 'two').error.code, 'USAGE')
  assert.equal(cli(home, 'deliver', dir, '-m', '  ').error.code, 'USAGE')
  assert.equal(cli(home, 'show', 'k1', '--resolve').error.code, 'USAGE')
  assert.equal(JSON.parse(run('--json', 'diff').stdout).error.code, 'USAGE')
  assert.equal(existsSync(home), false)
})

test('the bundled CLI works without the web server, and errors have stable JSON codes', (t) => {
  const { dir, put, home } = workspace(t)
  put('index.md', 'hello')
  assert.match(cli(home, 'preview', dir).url, /\/preview\//)
  const one = cli(home, 'deliver', dir, '--name', 'night-review', '-m', 'Check it')
  assert.equal(one.url, 'http://127.0.0.1:4317/a/night-review')
  const [id] = one.ref.split('/v')
  assert.ok(one.created)
  assert.equal(cli(home, 'deliver', dir).created, false)
  assert.equal(cli(home, 'list', 'night').artifacts[0].id, one.id)
  const file = cli(home, 'show', one.url, 'index.md').files[0]
  assert.deepEqual(cli(home, 'show', `${one.url}/v1?view=index.md`).files, [file])
  assert.equal(readFileSync(file.snapshot_file, 'utf8'), 'hello')
  const receipt = cli(home, 'annotate', one.ref, 'index.md:1', '-m', '问题')
  assert.equal(new URL(receipt.url).origin, 'http://127.0.0.1:4317')
  assert.equal(cli(home, 'annotate', id).annotations[0].note_ref, receipt.note_ref)
  assert.equal(cli(home, 'annotate', receipt.url, '--resolve').status, 'resolved')
  assert.deepEqual(cli(home, 'annotate', id).annotations, [])
  assert.equal(cli(home, 'annotate', id, '-m', 'x').error.code, 'VERSION_REQUIRED')
  assert.equal(cli(home, 'annotate', receipt.url, '--resolve', '--reopen').error.code, 'USAGE')
  put('index.md', 'hello again')
  const two = cli(home, 'deliver', dir)
  assert.deepEqual(cli(home, 'diff', one.ref, two.ref).changes, { 'index.md': 'modified' })
})

test('shared and network services keep their configured host and port', async (t) => {
  const { home } = workspace(t)
  for (const options of [{ origin: 'http://127.0.0.1', shared: true }, { origin: 'http://192.0.2.1:4319' }]) {
    const lib = new Library({ home, ...options })
    const server = createAppServer(lib).listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const { port } = server.address() as AddressInfo
      const response = await fetch(`http://127.0.0.1:${port}/`)
      assert.equal(response.status, 403, lib.origin)
    } finally {
      server.close()
      lib.close()
    }
  }
})

test('review writes use the host session and a new CLI process can read the feedback', async (t) => {
  const { lib, put, dir, home } = workspace(t)
  const html = '<!doctype html><p id="seat">余 8 张</p>'
  put('index.html', html)
  put('示例 file.ts', 'type Review = string')
  put('nested/%20 #.md', 'percent')
  put('nested/  #.md', 'space')
  put('commented.html', '<!-- made by a tool -->\n<!DOCTYPE html><p>standards mode</p>')
  put('comments.html', `${'<!---->'.repeat(2000)}<p>hi`)
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const server = createAppServer(lib)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const headers = { origin: lib.origin, 'x-artiflux': 'review', 'content-type': 'application/json' }
  const call = (path: string, data?: object | string, extra = {}) =>
    new Promise<{ status: number; body: string; type?: string; policy?: string; cors?: string; range?: string }>(
      (done, reject) => {
        const req = request(
          {
            hostname: '127.0.0.1',
            port,
            path,
            method: data ? 'POST' : 'GET',
            headers: { host: new URL(lib.origin).host, ...extra },
          },
          (response) => {
            let body = ''
            response.setEncoding('utf8').on('data', (chunk) => {
              body += chunk
            })
            response.once('end', () =>
              done({
                status: response.statusCode!,
                body,
                type: response.headers['content-type'],
                policy: response.headers['content-security-policy']?.toString(),
                cors: response.headers['access-control-allow-origin'],
                range: response.headers['content-range'],
              }),
            )
          },
        )
        req.on('error', reject)
        req.end(typeof data === 'string' ? data : JSON.stringify(data))
      },
    )
  try {
    const url = `/a/${ref}`
    for (const path of ['/', url, `${url}/`, '/app.js', '/app.css'])
      assert.equal((await call(path)).status, 200, path)
    for (const path of ['/brand/logo.svg', '/brand/wordmark.svg']) {
      const image = await call(path)
      assert.equal(image.status, 200, path)
      assert.match(image.type!, /^image\/svg\+xml/, path)
    }
    assert.equal((await call('/a/id/0')).status, 404)
    assert.equal((await call('/bridge.js')).status, 404)
    const { content } = JSON.parse((await call(`/api/revision?ref=${ref}`)).body)
    assert.equal((await call(`/content/forged/index.html`)).status, 403)
    const source = await call(`${content}${encodeURIComponent('示例 file.ts')}`)
    assert.match(source.type!, /^text\/plain/)
    assert.equal(source.body, 'type Review = string')
    for (const [file, text] of [
      ['%20 #.md', 'percent'],
      ['  #.md', 'space'],
    ]) {
      const reply = await call(`${content}nested/${encodeURIComponent(file)}`)
      assert.equal(reply.body, text)
    }
    const raw = await call(`${content}index.html?raw`)
    assert.equal(raw.body, html)
    assert.match(raw.type!, /^application\/octet-stream/)
    const page = await call(`${content}index.html`)
    assert.match(page.policy!, /sandbox allow-scripts/)
    assert.match(page.policy!, /form-action 'none'/)
    assert.ok(page.policy!.includes(`connect-src ${lib.origin}${content} `))
    assert.equal(page.cors, 'null')
    assert.equal((await call('/api/list')).cors, undefined)
    const part = await call(`${content}nested/${encodeURIComponent('  #.md')}`, undefined, {
      range: 'bytes=1-2',
    })
    assert.deepEqual([part.status, part.body, part.range], [206, 'pa', 'bytes 1-2/5'])
    assert.match(
      (await call(`${content}commented.html`)).body,
      /^<!-- made by a tool -->\n<!DOCTYPE html><script>/,
    )
    // Many comments without a doctype must not stall the server.
    assert.match((await call(`${content}comments.html`)).body, /^<script>/)
    assert.doesNotMatch(page.policy!, /allow-same-origin/)
    assert.match(page.body, /^<!doctype html><script>/)
    assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), html)
    assert.equal(
      lib.history
        .blob(lib.revision({ id: ref.split('/v')[0] }).files.find((f) => f.path === 'index.html')!.oid)
        .toString(),
      html,
    )
    assert.equal((await call(`${content}..%2Fcatalog.sqlite`)).status, 404)
    for (const host of ['example.invalid', 'localhost.example:4317', '192.0.2.1:4317', 'localhost:0']) {
      const response = await call('/api/list', undefined, { host, 'x-forwarded-host': 'localhost:4317' })
      assert.equal(response.status, 403, host)
    }
    for (const host of ['localhost:49669', '127.0.0.1:50066', '[::1]:50067', 'LOCALHOST:80']) {
      const forwarded = await call(`${content}index.html`, undefined, { host })
      assert.equal(forwarded.status, 200, host)
      const origin = new URL(`http://${host}`).origin
      assert.ok(forwarded.policy!.includes(`connect-src ${origin}${content} `))
    }
    const data = { ref, message: '太暗' }
    const position = { type: 'element', quote: '余 8 张', selector: '#seat', context: { sampleId: 'night-028' } }
    const batch = {
      ref,
      request_id: 'c'.repeat(24),
      notes: [{ message: data.message, target: 'index.html', positions: [position] }],
    }
    assert.equal((await call('/api/annotations', data)).status, 403)
    assert.equal((await call('/api/annotations', data, { ...headers, origin: 'null' })).status, 403)
    for (const bad of ['{', {}, { ...data, message: 1 }, { ...data, action: 'unknown' }]) {
      const response = await call('/api/annotations', bad, headers)
      assert.equal(response.status, 400)
      assert.equal(JSON.parse(response.body).error.code, 'INVALID_REQUEST')
    }
    const invalid = {
      ...batch,
      notes: [{ target: 'index.html', message: 'note', positions: [{ ...position, context: [] }] }],
    }
    assert.equal((await call('/api/complete', invalid, headers)).status, 400)
    const huge = await call('/api/annotations', { ...data, message: 'x'.repeat(128 * 1024) }, headers)
    assert.equal(huge.status, 413)
    assert.equal(JSON.parse(huge.body).error.code, 'TOO_LARGE')
    assert.equal((await call('/api/results', { ref, target: 'index.html', key: 'empty' }, headers)).status, 400)
    assert.equal((await call('/api/revision')).status, 400)
    const host = 'localhost:49669'
    const origin = `http://${host}`
    assert.equal((await call('/api/annotations', data, { ...headers, host })).status, 403)
    assert.equal((await call('/api/annotations', data, { ...headers, origin })).status, 403)
    const otherPort = { ...headers, host, origin: 'http://localhost:49670' }
    assert.equal((await call('/api/annotations', data, otherPort)).status, 403)
    assert.equal((await call('/api/annotations', data, { host, origin })).status, 403)
    const receipt = await call('/api/complete', batch, { ...headers, host, origin })
    assert.equal(receipt.status, 200)
    const saved = JSON.parse(receipt.body)
    assert.deepEqual(saved.notes, ['night-review/note@1'])
    const reply = await call(
      '/api/annotations',
      { ref: saved.notes[0], message: 'Got it' },
      { ...headers, host, origin },
    )
    assert.equal(JSON.parse(reply.body).url, '/a/night-review/note@1')
    assert.equal((await call('/a/night-review/note@1', undefined, { host })).status, 200)
    const result = {
      ref,
      target: 'index.html',
      key: 'visual_review',
      payload: { decision: 'revise' },
      request_id: 'a'.repeat(24),
    }
    assert.equal((await call('/api/results', result, headers)).status, 200)
    const conflicted = await call('/api/results', { ...result, payload: { decision: 'accept' } }, headers)
    assert.equal(conflicted.status, 409)
    assert.equal(JSON.parse(conflicted.body).error.code, 'CONFLICT')
    const read = cli(home, 'annotate', 'night-review')
    assert.equal(read.annotations.length, 1)
    assert.equal(read.annotations[0].note_ref, saved.notes[0])
    assert.deepEqual(read.annotations[0].positions, [position])
    assert.deepEqual(read.results[0].payload, result.payload)
    cli(home, 'annotate', read.annotations[0].note_ref, '--resolve', '-m', '已处理')
    const updated = JSON.parse((await call(`/api/revision?ref=${ref}`)).body)
    assert.deepEqual(updated.pending, [])
    assert.deepEqual(JSON.parse((await call('/api/results?id=night-review&key=visual_review')).body), {
      payload: result.payload,
    })
    assert.equal(JSON.parse((await call('/api/results?id=night-review&key=missing')).body).payload, null)
    assert.deepEqual(updated.arrivals, [])
    const latest = JSON.parse((await call(`/api/resolved?ref=${updated.scope}`)).body)
    assert.equal(latest.length, 1)
    assert.equal(latest[0].comment, '已处理')
    assert.equal(latest[0].ref, ref)
    assert.ok(!existsSync(join(home, 'cache')))
  } finally {
    server.close()
    await once(server, 'close')
  }
})

test('concurrent first deliveries publish one complete Git and SQLite store', async (t) => {
  const { root, dir, put } = workspace(t)
  const home = join(root, 'fresh')
  const env = { ...process.env, ARTIFLUX_HOME: home, ARTIFLUX_HOST: '127.0.0.1' }
  const refs = await Promise.all(
    Array.from({ length: 6 }, async (_, i) => {
      put(`page-${i}/index.md`, `Page ${i}`)
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [binary, 'deliver', join(dir, `page-${i}`), '--name', `page-${i}`, '--json'],
        { env },
      )
      return JSON.parse(stdout).ref
    }),
  )
  const listed = cli(home, 'list').artifacts.map((a: { latest_ref: string }) => a.latest_ref)
  assert.deepEqual(listed.sort(), refs.sort())
})

test('concurrent agents preserve all replies and only advance a branch once per shared change', async (t) => {
  const { desk, dir, lib, put, home } = workspace(t)
  put('index.html', 'first')
  const { ref } = lib.deliver(dir, { name: 'night-review' })
  const note = cli(home, 'annotate', ref, '-m', 'Check this')
  const [id] = ref.split('/v')
  put('index.html', 'second')
  const invoke = async (...args: string[]) => {
    const env = { ...process.env, ARTIFLUX_HOME: home, ARTIFLUX_HOST: '127.0.0.1' }
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [binary, ...args, '--json'], { env })
      return JSON.parse(stdout)
    } catch (err) {
      if (err instanceof Error && 'stdout' in err) {
        const output = JSON.parse(String(err.stdout))
        if (output.error?.code === 'CONFLICT') return output
      }
      throw err
    }
  }
  const messages = ['请复核颜色', '对照上版', '字号不变', '补充截图']
  await Promise.all(messages.map((m) => invoke('annotate', note.note_ref, '-m', m)))
  const replies = feedback(lib, note.note_ref).annotations[0].replies.map((r) => r.text)
  assert.deepEqual(replies.sort(), messages.sort())
  const attempts = await Promise.all(Array.from({ length: 4 }, () => invoke('deliver', dir)))
  assert.equal(attempts.filter((a) => a.created).length, 1)
  assert.equal(lib.history.versions(lib.catalog.find(id).id).length, 2)
  assert.equal((await desk.show(id, [])).ref, `${id}/v2`)
})
test('the first CLI call leaves a business repo clean and trash reports each explicit reference', (t) => {
  const { root } = workspace(t)
  const cwd = join(root, 'business')
  const home = join(root, 'personal')
  const env = { ...process.env, ARTIFLUX_HOME: home, ARTIFLUX_PORT: '4317', ARTIFLUX_HOST: '127.0.0.1' }
  execFileSync('git', ['init', '-q', cwd])
  const work = join(home, 'work', 'acceptance')
  mkdirSync(work, { recursive: true })
  writeFileSync(join(work, 'report.md'), '# Acceptance')
  const first = JSON.parse(
    execFileSync(process.execPath, [binary, 'deliver', work, '--json'], { cwd, env, encoding: 'utf8' }),
  )
  assert.equal(first.ref, 'acceptance/v1')
  assert.equal(first.url, 'http://127.0.0.1:4317/a/acceptance')
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' }), '')
  assert.equal(cli(home, 'list', cwd).artifacts[0].id, first.id)
  rmSync(cwd, { recursive: true })
  const demo = join(home, 'work', 'demo')
  cpSync(work, demo, { recursive: true })
  const other = cli(home, 'deliver', demo)
  assert.equal(cli(home, 'deliver', work).created, false)
  assert.deepEqual(
    cli(home, 'list').artifacts.map((a: { id: string }) => a.id),
    [other.id, first.id],
  )
  const mixed = spawnSync(
    process.execPath,
    [binary, 'remove', first.url, 'unknown', first.ref, other.id, '--json'],
    { env, encoding: 'utf8' },
  )
  assert.equal(mixed.status, 1)
  const { items } = JSON.parse(mixed.stdout)
  assert.equal(items[0].id, first.id)
  assert.ok(items[0].deleted_at)
  assert.equal(items[1].error.code, 'NOT_FOUND')
  assert.equal(items[2].error.code, 'INVALID_REF')
  assert.equal(items[3].id, other.id)
  assert.equal(cli(home, 'list').artifacts.length, 0)
  assert.equal(cli(home, 'list', '--trash').artifacts.length, 2)
  assert.equal(cli(home, 'show', first.url).error.code, 'NOT_FOUND')
  assert.deepEqual(
    cli(home, 'restore', 'acceptance', other.url).items.map((i: { id: string }) => i.id),
    [first.id, other.id],
  )
  assert.equal(cli(home, 'show', first.url).working_directory, work)
  assert.equal(readFileSync(join(demo, 'report.md'), 'utf8'), '# Acceptance')
})
