import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { zValidator } from '@hono/zod-validator'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import type { Library } from '../app/library.ts'
import { validate } from '../core/inputs.ts'
import { labelPattern, Problem, requireValue, signed } from '../core/model.ts'
import type { Auth } from './public.d.ts'

export type { Auth } from './public.d.ts'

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

// The CLI and the service it starts run from the same bundled file.
export const buildId = () => hash('sha256', readFileSync(import.meta.filename)).slice(0, 16)

export function instanceProof(lib: Library, pid: number, automatic: boolean) {
  return lib.catalog.seal(`serve:${pid}:${automatic}:${lib.home}`)
}

export function identify(lib: Library, auth?: Auth): MiddlewareHandler<Env> {
  async function visitor(c: Context<Env>) {
    const [, token] = c.req.header('Authorization')?.match(/^Bearer (\S+)$/) ?? []
    if (token) {
      const name = lib.catalog.holder(token)
      if (!name) return
      const label = decodeURIComponent(c.req.header('X-Artiflux-Author') ?? 'cli')
      requireValue(label !== 'web' && labelPattern.test(label), 'INVALID_AUTHOR', 'Choose a plain author name.')
      c.set('sender', name)
      return signed(name, label)
    }
    if (c.req.path.startsWith('/remote/')) return
    if (auth) {
      let account: string | undefined | null
      try {
        account = await auth.identify(c.req.raw)
      } catch {
        throw new Problem('UNAVAILABLE', 'The sign-in service is unavailable.')
      }
      if (!account) return
      if (typeof account !== 'string' || account === 'web' || !labelPattern.test(account)) {
        console.error('Artiflux received an invalid account from identify()')
        throw new Problem('DENIED', 'Invalid account name.')
      }
      return account
    }
    // A name may itself contain dots.
    const [, expires, seal, name] = getCookie(c, cookie)?.match(/^(\d+)\.([0-9a-f]+)\.(.+)$/) ?? []
    if (!name || Number(expires) <= Date.now() / 1000) return
    const text = lib.catalog.session(name, Number(expires))
    return text && lib.catalog.sealed(text, seal) ? name : undefined
  }
  return async (c, next) => {
    const author = lib.shared ? await visitor(c) : 'web'
    if (author) c.set('author', author)
    await next()
  }
}

export function sessions(lib: Library, instance?: Instance, auth?: Auth) {
  return new Hono<Env>()
    .get('/me', (c) =>
      c.json({
        name: c.var.author,
        shared: lib.shared,
        instance,
        sso: !!auth,
        servers: instance?.local ? lib.catalog.remotes().map((r) => r.url) : [],
      }),
    )
    .post('/login', zValidator('json', z.object({ token: z.string() }), validate), (c) => {
      requireValue(lib.shared && !auth, 'DENIED', 'Use this site’s sign-in page.')
      const name = lib.catalog.holder(c.req.valid('json').token.trim(), true)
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
