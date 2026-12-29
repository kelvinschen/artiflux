import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { importFeedback } from '../app/annotations.ts'
import type { Library } from '../app/library.ts'
import { importInput, validate } from '../core/inputs.ts'
import { requireValue } from '../core/model.ts'
import type { Env } from './auth.ts'

const id = z.object({ id: z.string().regex(/^[0-9a-f]{10}$/) })
const commit = z.string().regex(/^[0-9a-f]{40}$/)
const push = z.object({
  head: commit,
  base: commit.or(z.literal('')),
  name: z
    .string()
    .max(255)
    .regex(/^\P{Cc}+$/u),
})

/** What only another Artiflux needs: whole histories, and the feedback that moves with them. */
export function remote(lib: Library) {
  return new Hono<Env>()
    .use(async (c, next) => {
      requireValue(c.var.sender, 'UNAUTHORIZED', 'Present a token for this server.')
      await next()
    })
    .get('/pack/:id', zValidator('param', id, validate), (c) => {
      const { id } = lib.catalog.hosted(c.req.valid('param').id)
      const head = lib.history.head(id)
      requireValue(head, 'NOT_FOUND', `Nothing was delivered to ${id}.`)
      const have = c.req.query('have') ?? ''
      const known = commit.safeParse(have).success && lib.history.contains(head, have)
      c.header('Content-Type', 'application/octet-stream')
      return c.body(Readable.toWeb(lib.history.pack(head, known ? have : '')) as globalThis.ReadableStream)
    })
    .post('/pack/:id', zValidator('param', id, validate), zValidator('query', push, validate), async (c) => {
      const { head, base, name } = c.req.valid('query')
      requireValue(c.req.raw.body, 'INVALID_PACK', 'Send a pack.')
      await lib.history.unpack(Readable.fromWeb(c.req.raw.body as ReadableStream))
      return c.json(lib.receive(c.req.valid('param').id, name, head, base, c.var.sender!))
    })
    .post('/import', zValidator('json', importInput, validate), (c) =>
      c.json(importFeedback(lib, c.req.valid('json'), c.var.sender!)),
    )
    .post('/remove', zValidator('json', id, validate), (c) => {
      const { id } = lib.catalog.hosted(c.req.valid('json').id)
      const owner = lib.history.versions(id)[0]?.author.split('/')[0]
      requireValue(
        !owner || owner === c.var.sender,
        'DENIED',
        `Only ${owner}, who published it, or the server's administrator can remove this artifact.`,
      )
      lib.remove(id)
      return c.json({ id })
    })
}

export type RemoteApi = ReturnType<typeof remote>
