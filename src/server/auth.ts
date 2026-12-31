import { zValidator } from '@hono/zod-validator'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import type { Library } from '../app/library.ts'
import { validate } from '../core/inputs.ts'
import { labelPattern, requireValue, signed } from '../core/model.ts'

/** `author` signs whatever the request writes. `sender` is set when a CLI presented a token. */
export type Env = { Variables: { origin: string; author: string; sender?: string } }

const cookie = 'artiflux'
const lifetime = 30 * 24 * 60 * 60

export interface Instance {
  local: boolean
  build: string
  pid: number
  automatic: boolean
  proof: string
}

export function instanceProof(lib: Library, pid: number, automatic: boolean) {
  return lib.catalog.seal(`serve:${pid}:${automatic}:${lib.home}`)
}

export function identify(lib: Library): MiddlewareHandler<Env> {
  function visitor(c: Context<Env>) {
    const [, token] = c.req.header('Authorization')?.match(/^Bearer (\S+)$/) ?? []
    if (token) {
      const name = lib.catalog.holder(token)
      if (!name) return
      const label = decodeURIComponent(c.req.header('X-Artiflux-Author') ?? 'cli')
      requireValue(label !== 'web' && labelPattern.test(label), 'INVALID_AUTHOR', 'Choose a plain author name.')
      c.set('sender', name)
      return signed(name, label)
    }
    // A name may itself contain dots.
    const [, expires, seal, name] = getCookie(c, cookie)?.match(/^(\d+)\.([0-9a-f]+)\.(.+)$/) ?? []
    if (!name || Number(expires) <= Date.now() / 1000) return
    const text = lib.catalog.session(name, Number(expires))
    return text && lib.catalog.sealed(text, seal) ? name : undefined
  }
  return async (c, next) => {
    const author = lib.shared ? visitor(c) : 'web'
    if (author) c.set('author', author)
    await next()
  }
}

export function sessions(lib: Library, instance?: Instance) {
  return new Hono<Env>()
    .get('/me', (c) => c.json({ name: c.var.author, shared: lib.shared, instance }))
    .post('/login', zValidator('json', z.object({ token: z.string() }), validate), (c) => {
      const name = lib.catalog.holder(c.req.valid('json').token.trim())
      requireValue(name, 'UNAUTHORIZED', 'This token is not valid here.')
      const expires = Math.floor(Date.now() / 1000) + lifetime
      const seal = lib.catalog.seal(lib.catalog.session(name, expires)!)
      setCookie(c, cookie, `${expires}.${seal}.${name}`, {
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
        secure: lib.origin.startsWith('https:'),
        maxAge: lifetime,
      })
      return c.json({ name })
    })
    .post('/logout', (c) => {
      deleteCookie(c, cookie, { path: '/', secure: lib.origin.startsWith('https:') })
      return c.json({})
    })
}
