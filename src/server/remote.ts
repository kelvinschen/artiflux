import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { importFeedback } from '../app/annotations.ts'
import { changes, type Library, select } from '../app/library.ts'
import { importInput, validate } from '../core/inputs.ts'
import { namePattern, Problem, requireValue } from '../core/model.ts'
import { parseRef } from '../core/refs.ts'
import { included } from '../storage/files.ts'
import type { Env } from './auth.ts'

const id = z.object({ id: z.string().regex(/^af_[0-9a-f]{24}$/) })
const commit = z.string().regex(/^[0-9a-f]{40}$/)
const ref = z.object({ ref: z.string() })
const share = id.extend({ name: z.string().max(255).regex(namePattern) })
const pack = share.extend({
  head: commit,
  title: z
    .string()
    .max(255)
    .regex(/^\P{Cc}+$/u)
    .optional(),
})
const delivery = id.extend({
  base: commit,
  message: z.string().optional(),
  files: z.array(z.object({ path: z.string(), oid: commit, size: z.int().nonnegative() })).min(1),
})

/** Only blobs in the current tree can be reused without sending bytes. */
async function deliver(lib: Library, form: FormData, author: string) {
  const manifest = form.get('manifest')
  requireValue(typeof manifest === 'string', 'INVALID_REQUEST', 'Send a file manifest.')
  let parsed: z.infer<typeof delivery>
  try {
    parsed = delivery.parse(JSON.parse(manifest))
  } catch {
    throw new Problem('INVALID_REQUEST', 'Invalid file manifest.')
  }
  const { id, base, files, message } = parsed
  const item = lib.catalog.hosted(id)
  const last = select(lib.history.versions(id))
  const current = lib.history.files(last.commit)
  const paths = new Set(files.map((f) => f.path))
  requireValue(
    paths.size === files.length &&
      files.every((f) =>
        f.path.split('/').every((part, i, parts) => included(part) && !paths.has(parts.slice(0, i).join('/'))),
      ),
    'INVALID_PATH',
    'Use unique paths of regular files.',
  )
  if (!Object.keys(changes(current, files)).length) return { ...last, created: false }
  requireValue(last.commit === base, 'CONFLICT', `Check ${item.name}/v${last.version} before continuing.`)
  lib.history.capacity()
  const known = new Set(current.map((f) => f.oid))
  for (const file of files) {
    if (known.has(file.oid)) continue
    const blob = form.get(file.oid)
    requireValue(
      blob instanceof File &&
        blob.size === file.size &&
        lib.history.storeBlob(Buffer.from(await blob.arrayBuffer())) === file.oid,
      'INVALID_FILE',
      `Missing or changed file: ${file.path}`,
    )
    known.add(file.oid)
  }
  const next = lib.prepare(item, files, last, author, message)
  lib.catalog.delivered(item, null, next.commit, () => lib.history.advance(id, next.commit, base))
  return next
}

export function remote(lib: Library) {
  const { catalog, history } = lib
  return new Hono<Env>()
    .use(async (c, next) => {
      requireValue(c.var.sender, 'UNAUTHORIZED', 'Present a token for this server.')
      await next()
    })
    .get('/find', zValidator('query', ref, validate), (c) => {
      const { id, name, title } = catalog.hosted(c.req.valid('query').ref)
      return c.json({ id, name, title })
    })
    .get('/revision', zValidator('query', ref, validate), (c) =>
      c.json(lib.revision(parseRef(c.req.valid('query').ref, lib.origin))),
    )
    .get('/diff', zValidator('query', z.object({ from: z.string(), to: z.string() }), validate), (c) => {
      const { from, to } = c.req.valid('query')
      return c.json(lib.diff(from, to))
    })
    .get(
      '/watch',
      zValidator('query', ref.extend({ after: z.string().regex(/^\d+$/).optional() }), validate),
      (c) => {
        const { ref, after } = c.req.valid('query')
        return c.json(lib.inputs(parseRef(ref, lib.origin), after === undefined ? undefined : Number(after)))
      },
    )
    .get(
      '/snapshot/:id/:version',
      zValidator('param', id.extend({ version: z.string().regex(/^[1-9]\d*$/) }), validate),
      (c) => {
        const { id, version } = c.req.valid('param')
        catalog.hosted(id)
        const tree = history.tree(select(history.versions(id), Number(version)).commit)
        c.header('Content-Type', 'application/octet-stream')
        c.header('X-Artiflux-Tree', tree)
        return c.body(Readable.toWeb(history.pack(tree)) as globalThis.ReadableStream)
      },
    )
    .post('/deliver', async (c) => {
      const form = await c.req.formData().catch(() => {
        throw new Problem('INVALID_REQUEST', 'Send files as form data.')
      })
      return c.json(await deliver(lib, form, c.var.author))
    })
    .get('/share', zValidator('query', share, validate), (c) => {
      const { id, name } = c.req.valid('query')
      return c.json({ transfer: catalog.status(id, name, c.var.sender!) })
    })
    .post('/pack', zValidator('query', pack, validate), async (c) => {
      const { id, head, name, title } = c.req.valid('query')
      requireValue(c.req.raw.body, 'INVALID_PACK', 'Send a pack.')
      const previous = catalog.status(id, name, c.var.sender!)
      if (previous) return c.json(previous)
      history.capacity()
      await history.unpack(Readable.fromWeb(c.req.raw.body as ReadableStream))
      history.check(head, c.var.sender!)
      const result = catalog.receive({ id, name, title: title ?? null }, c.var.sender!, () =>
        history.advance(id, head, ''),
      )
      history.tidy()
      return c.json(result)
    })
    .post('/import', zValidator('json', importInput, validate), (c) =>
      c.json(importFeedback(lib, c.req.valid('json'), c.var.sender!)),
    )
    .post('/finish', zValidator('json', id.extend({ last_note: z.int().nonnegative() }), validate), (c) => {
      const { id, last_note } = c.req.valid('json')
      catalog.finish(id, last_note, c.var.sender!)
      return c.json({ name: catalog.hosted(id).name })
    })
    .post('/remove', zValidator('json', id, validate), (c) => {
      const { id } = catalog.hosted(c.req.valid('json').id)
      const owner = history.versions(id)[0].author.split('/')[0]
      requireValue(
        owner === c.var.sender,
        'DENIED',
        `Only ${owner} or the server administrator can remove this Artifact.`,
      )
      lib.remove(id)
      return c.json({ id })
    })
}

export type RemoteApi = ReturnType<typeof remote>
