import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createArtiflux } from 'artiflux/server'
import { protocol } from '../src/core/model.ts'
import { workspace } from './support.ts'

const url = 'https://art.example.com'
const form = (fields: Record<string, string>) => ({
  method: 'POST',
  body: new URLSearchParams({ client_id: 'artiflux', ...fields }),
})
function post(data: unknown, headers: Record<string, string> = {}) {
  return {
    method: 'POST',
    headers: { origin: url, 'X-Artiflux': 'review', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
  }
}

test('the server entry point applies SSO only to web requests, leaving signed previews and CLI available', async (t) => {
  const { home, lib, dir, put } = workspace(t)
  put('index.html', 'hello')
  const { ref, id } = lib.deliver(dir, { name: 'night-review' })
  const token = lib.catalog.addToken('cli-user')
  let calls = 0
  const app = createArtiflux({
    home,
    url,
    auth: {
      signIn: '/company/sign-in',
      identify(req) {
        calls++
        const account = req.headers.get('test-user')
        if (account === 'unavailable') throw Error('SSO down')
        return account
      },
    },
  })
  const request = (path: string, init?: RequestInit) => app.fetch(new Request(url + path, init))
  const user = { 'test-user': 'lin' }
  const cli = { authorization: `Bearer ${token}` }
  try {
    const page = await request(`/a/${id}/v1`)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('location'), null)
    const guest = await request('/api/me')
    assert.equal(guest.status, 401)
    assert.equal((await guest.json()).error.signIn, '/company/sign-in')
    assert.equal((await request('/api/me', { headers: { 'test-user': 'unavailable' } })).status, 503)
    const log = t.mock.method(console, 'error', () => {})
    assert.equal((await request('/api/me', { headers: { 'test-user': 'bad/name' } })).status, 403)
    assert.equal(log.mock.callCount(), 1)
    log.mock.restore()
    const view = await (await request(`/api/revision?ref=${ref}`, { headers: user })).json()
    const before = calls
    assert.equal((await request(`${view.content}index.html`)).status, 200)
    assert.equal((await request('/remote/find?ref=night-review')).status, 401)
    assert.equal((await request('/remote/find?ref=night-review', { headers: cli })).status, 200)
    assert.equal((await (await request('/api/me', { headers: cli })).json()).name, 'cli-user/cli')
    assert.equal((await request('/')).status, 200)
    assert.equal(calls, before)
    assert.equal((await request('/api/login', post({ token }))).status, 403)
    const version = await request('/api/me', { headers: { ...cli, 'X-Artiflux-Protocol': String(protocol + 1) } })
    assert.equal((await version.json()).error.code, 'PROTOCOL')
  } finally {
    app.close()
  }
})

test('device codes require one browser decision, respect polling intervals and issue revocable CLI-only tokens', async (t) => {
  const { home, lib } = workspace(t)
  const app = createArtiflux({ home, url })
  const request = (path: string, init: RequestInit) => app.fetch(new Request(url + path, init))
  const device = async () => (await request('/oauth/device', form({}))).json()
  const token = (device_code: string) =>
    request('/oauth/token', form({ device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }))
  try {
    const login = await request('/api/login', post({ token: lib.catalog.addToken('lin') }))
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    const first = await device()
    assert.equal(first.expires_in, 600)
    assert.equal(first.verification_uri, `${url}/connect`)
    assert.equal((await (await token(first.device_code)).json()).error, 'authorization_pending')
    assert.equal((await (await token(first.device_code)).json()).error, 'slow_down')
    const approve = (code: string, approve = true) => request('/api/connect', post({ code, approve }, { cookie }))
    assert.equal((await request('/api/connect', post(null, { cookie }))).status, 400)
    const denied = await device()
    await approve(denied.user_code, false)
    assert.equal((await (await token(denied.device_code)).json()).error, 'access_denied')
    const active = await device()
    assert.equal((await approve(active.user_code)).status, 200)
    assert.equal((await approve(active.user_code)).status, 400)
    const credential = await (await token(active.device_code)).json()
    assert.equal(credential.expires_in, 90 * 86400)
    assert.equal((await (await token(active.device_code)).json()).error, 'expired_token')
    const key = credential.access_token
    assert.equal(lib.catalog.holder(key), 'lin')
    assert.equal((await request('/api/login', post({ token: key }))).status, 401)
    assert.equal(
      (
        await request(
          '/api/connect',
          post({ code: first.user_code, approve: true }, { authorization: `Bearer ${key}` }),
        )
      ).status,
      403,
    )
    assert.equal(lib.catalog.holder(lib.catalog.addToken('other', Date.now() - 1)), undefined)
    lib.catalog.removeToken('lin')
    assert.equal(lib.catalog.holder(key), undefined)
  } finally {
    app.close()
  }
})
