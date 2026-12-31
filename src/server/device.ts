import { randomBytes, randomInt } from 'node:crypto'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import type { Library } from '../app/library.ts'
import { validate } from '../core/inputs.ts'
import { requireValue } from '../core/model.ts'
import type { Env } from './auth.ts'

const alphabet = 'BCDFGHJKLMNPQRSTVWXYZ'
const lifetime = 600
const deviceLifetime = 90 * 86400
const grantType = 'urn:ietf:params:oauth:grant-type:device_code'

/** Only pending authorizations live in memory. The device secret never goes to the browser. */
export function devices(lib: Library) {
  const pending = new Map<
    string,
    { code: string; expires: number; next: number; interval: number; account?: string }
  >()
  return new Hono<Env>()
    .post('/oauth/device', async (c) => {
      const form = await c.req.parseBody()
      if (form.client_id !== 'artiflux') return c.json({ error: 'invalid_client' }, 400)
      for (const [secret, item] of pending) if (item.expires <= Date.now()) pending.delete(secret)
      const device_code = randomBytes(32).toString('base64url')
      const group = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')
      const user_code = `${group()}-${group()}`
      const interval = 2
      pending.set(device_code, { code: user_code, expires: Date.now() + lifetime * 1000, next: 0, interval })
      return c.json({
        device_code,
        user_code,
        verification_uri: `${lib.origin}/connect`,
        expires_in: lifetime,
        interval,
      })
    })
    .post(
      '/api/connect',
      zValidator('json', z.strictObject({ code: z.string(), approve: z.boolean() }), validate),
      (c) => {
        requireValue(c.var.author && !c.var.sender, 'DENIED', 'Approve a device from the signed-in browser.')
        const { code, approve } = c.req.valid('json')
        const item = [...pending.values()].find((item) => item.code === code && item.expires > Date.now())
        requireValue(
          item && item.account === undefined,
          'INVALID_CODE',
          '授权码无效、已使用或已过期，请在终端重新发起登录。',
        )
        item.account = approve ? c.var.author : ''
        return c.json({ approved: approve })
      },
    )
    .post('/oauth/token', async (c) => {
      const { client_id, device_code, grant_type } = await c.req.parseBody()
      if (client_id !== 'artiflux' || grant_type !== grantType || typeof device_code !== 'string')
        return c.json({ error: 'invalid_request' }, 400)
      const item = pending.get(device_code)
      if (!item || item.expires <= Date.now()) return c.json({ error: 'expired_token' }, 400)
      if (item.next > Date.now()) {
        item.interval += 5
        item.next = Date.now() + item.interval * 1000
        return c.json({ error: 'slow_down' }, 400)
      }
      item.next = Date.now() + item.interval * 1000
      if (item.account === undefined) return c.json({ error: 'authorization_pending' }, 400)
      pending.delete(device_code)
      if (!item.account) return c.json({ error: 'access_denied' }, 400)
      const access_token = lib.catalog.addToken(item.account, Date.now() + deviceLifetime * 1000)
      return c.json({ access_token, token_type: 'Bearer', expires_in: deviceLifetime })
    })
}

export type DeviceApi = ReturnType<typeof devices>
