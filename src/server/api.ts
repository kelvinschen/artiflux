import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  annotate,
  change,
  complete,
  feedback,
  resolved,
  reviewFeedback,
  submitResult,
} from '../app/annotations.ts'
import { Desk } from '../app/desk.ts'
import type { Library } from '../app/library.ts'
import { annotationInput, batchInput, changeInput, resultInput, validate } from '../core/inputs.ts'
import { requireValue } from '../core/model.ts'
import { type Auth, type Env, type Instance, sessions } from './auth.ts'
import type { Content } from './content.ts'

const reference = z.object({ ref: z.string() })
export function api(lib: Library, content: Content, instance?: Instance, auth?: Auth) {
  return new Hono<Env>()
    .route('/', sessions(lib, instance, auth))
    .post(
      '/share',
      zValidator(
        'json',
        z.strictObject({
          id: z.string(),
          server: z.string(),
          as: z.string().optional(),
          yes: z.boolean().optional(),
        }),
        validate,
      ),
      async (c) => {
        requireValue(instance?.local, 'DENIED', 'Only a local review window can share an Artifact.')
        const { id, server, as, yes } = c.req.valid('json')
        return c.json(await new Desk(lib, 'cli').share(id, server, { as, yes }))
      },
    )
    .get(
      '/list',
      zValidator(
        'query',
        z.object({
          q: z.string().optional(),
          size: z.literal('1').optional(),
          trash: z.literal('1').optional(),
          all: z.literal('1').optional(),
        }),
        validate,
      ),
      (c) => {
        const { q, size, trash, all } = c.req.valid('query')
        const manage = lib.shared || !!instance?.local
        requireValue(!trash || manage, 'DENIED', 'Open the trash on the host machine.')
        const limit = q || size || trash || all ? undefined : 12
        const { artifacts } = lib.list(q, {
          size: !!size,
          trash: !!trash,
          account: c.var.sender ?? c.var.author,
          limit: limit && limit + 1,
        })
        const more = !!limit && artifacts.length > limit
        if (more) artifacts.pop()
        return c.json({ artifacts, more, manage })
      },
    )
    .post('/pin', zValidator('json', z.object({ id: z.string(), pinned: z.boolean() }), validate), (c) => {
      requireValue(lib.shared || instance?.local, 'DENIED', 'Pin on this machine.')
      const { id, pinned } = c.req.valid('json')
      lib.catalog.pin(id, c.var.sender ?? c.var.author, pinned)
      return c.json({ id, pinned })
    })
    .post(
      '/trash',
      zValidator('json', z.object({ id: z.string().regex(/^[a-z0-9_-]+$/), restore: z.boolean() }), validate),
      async (c) => {
        const { id, restore } = c.req.valid('json')
        if (lib.shared) return c.json(lib.catalog.trash(id, restore, c.var.sender ?? c.var.author))
        requireValue(instance?.local, 'DENIED', 'Manage Artifacts on this machine.')
        const { server, ...item } = await new Desk(lib, 'cli').trash(id, restore)
        return c.json(item)
      },
    )
    .get('/history', zValidator('query', reference, validate), (c) => c.json(lib.menu(c.req.valid('query').ref)))
    .get('/head', zValidator('query', reference, validate), (c) => {
      const entry = lib.catalog.find(c.req.valid('query').ref)
      if (entry.remote) return c.json({ moved: `${entry.remote}/a/${entry.name}` })
      const { id, name } = lib.catalog.hosted(entry.id)
      return c.json({ name, commit: lib.history.head(id), feedback: lib.catalog.stamp(id) })
    })
    .get('/feedback', zValidator('query', reference.extend({ target: z.string().optional() }), validate), (c) => {
      const { ref, target } = c.req.valid('query')
      return c.json(feedback(lib, ref, target))
    })
    .get('/resolved', zValidator('query', reference.extend({ target: z.string().optional() }), validate), (c) =>
      c.json(resolved(lib, c.req.valid('query'))),
    )
    .get(
      '/revision',
      zValidator(
        'query',
        reference.extend({
          scope: z.literal('all').optional(),
          after: z.coerce.number().int().nonnegative().optional(),
        }),
        validate,
      ),
      (c) => {
        const { ref, ...options } = c.req.valid('query')
        const view = content.view(ref)
        const panel = view.versions.length
          ? reviewFeedback(lib, view, { ...options, author: c.var.author })
          : undefined
        const manageable =
          !!panel &&
          (lib.shared ? lib.catalog.find(view.id).owner === (c.var.sender ?? c.var.author) : !!instance?.local)
        return c.json({ ...view, ...panel, manageable })
      },
    )
    .post('/complete', zValidator('json', batchInput, validate), (c) => {
      requireValue(!c.var.sender, 'DENIED', 'Complete annotations from the review window.')
      return c.json(complete(lib, c.req.valid('json'), c.var.author))
    })
    .post('/annotations', zValidator('json', annotationInput, validate), (c) => {
      const receipt = annotate(lib, c.req.valid('json'), c.var.author, !c.var.sender)
      if (!c.var.sender) receipt.url = new URL(receipt.url).pathname
      return c.json(receipt)
    })
    .post('/change', zValidator('json', changeInput, validate), (c) => {
      const { ref, message } = c.req.valid('json')
      return c.json(change(lib, ref, message, c.var.author))
    })
    .get('/screenshots/:id/:note', (c) => {
      const { id } = lib.catalog.hosted(c.req.param('id'))
      c.header('Content-Type', 'image/png')
      return c.body(lib.catalog.screenshot(id, c.req.param('note')))
    })
    .get(
      '/results',
      zValidator('query', resultInput.pick({ key: true }).extend({ id: z.string() }), validate),
      (c) => {
        const { id, key } = c.req.valid('query')
        return c.json({ payload: lib.catalog.result(lib.catalog.hosted(id).id, key) })
      },
    )
    .post('/results', zValidator('json', resultInput, validate), (c) => {
      requireValue(!c.var.sender, 'DENIED', 'Submit results from the review window.')
      const { ref, target, key, payload, request_id } = c.req.valid('json')
      return c.json(submitResult(lib, ref, target, key, payload, request_id, c.var.author))
    })
}

// The browser imports this type only. No server code is shipped with the UI.
export type Api = ReturnType<typeof api>
