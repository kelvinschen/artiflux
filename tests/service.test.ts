import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type TestContext, test } from 'node:test'
import { promisify } from 'node:util'
import type { Instance } from '../src/server/auth.ts'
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
    const receipts = await Promise.all([run(preview), run(preview), run(['deliver', dir])])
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
