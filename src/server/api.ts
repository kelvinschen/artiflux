import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { annotate, change, confirmResult, feedback, reviewFeedback } from '../app/annotations.ts'
import type { Library } from '../app/library.ts'
import { annotationInput, changeInput, resultInput, validate } from '../core/inputs.ts'
import type { AnnotationInput } from '../core/model.ts'
import { type Auth, type Env, type Instance, sessions } from './auth.ts'
import type { Content } from './content.ts'

const reference = z.object({ ref: z.string() })

export function api(lib: Library, content: Content, instance?: Instance, auth?: Auth) {
  function save(c: Context<Env>, input: AnnotationInput, image?: Buffer) {
    const receipt = annotate(lib, input, image, c.var.author)
    if (!c.var.sender) {
      const url = new URL(receipt.url)
      receipt.url = url.pathname + url.search + url.hash
    }
    return c.json(receipt)
  }

  return new Hono<Env>()
    .route('/', sessions(lib, instance, auth))
    .get('/list', zValidator('query', z.object({ q: z.string().optional() }), validate), (c) =>
      c.json(lib.list(c.req.valid('query').q)),
    )
    .get('/history', zValidator('query', reference, validate), async (c) =>
      c.json(await lib.menu(c.req.valid('query').ref)),
    )
    .get('/head', zValidator('query', reference, validate), (c) => {
      const { id, name } = lib.catalog.hosted(c.req.valid('query').ref)
      return c.json({ name, commit: lib.history.head(id), feedback: lib.catalog.stamp(id) })
    })
    .get('/feedback', zValidator('query', reference.extend({ target: z.string().optional() }), validate), (c) => {
      const { ref, target } = c.req.valid('query')
      return c.json(feedback(lib, ref, target))
    })
    .get(
      '/revision',
      zValidator('query', reference.extend({ base: z.literal('1').optional() }), validate),
      (c) => {
        const { ref, base } = c.req.valid('query')
        const view = content.view(ref)
        // Read the stamp first. Feedback that lands in between then triggers one more read.
        const feedback = view.versions.length ? lib.catalog.stamp(view.ref.split('@')[0]) : undefined
        const panel = view.versions.length ? reviewFeedback(lib, view, !!base) : undefined
        return c.json({
          ...view,
          feedback,
          annotations: panel?.annotations,
          pending: panel?.pending,
          results: panel?.results,
        })
      },
    )
    .post('/annotations', zValidator('json', annotationInput, validate), (c) => save(c, c.req.valid('json')))
    .post('/change', zValidator('json', changeInput, validate), (c) => {
      const { ref, message } = c.req.valid('json')
      return c.json(change(lib, ref, message, c.var.author))
    })
    .post(
      '/captures',
      zValidator('json', annotationInput.extend({ png: z.string().regex(/^data:image\/png;base64,/) }), validate),
      (c) => {
        const { png, ...input } = c.req.valid('json')
        return save(c, input, Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'))
      },
    )
    .get('/screenshots/:id', (c) => {
      c.header('Content-Type', 'image/png')
      return c.body(lib.catalog.screenshot(c.req.param('id')))
    })
    .post('/results', zValidator('json', resultInput, validate), (c) => {
      const { ref, target, key, payload, request_id } = c.req.valid('json')
      return c.json(confirmResult(lib, ref, target, key, payload, request_id, c.var.author))
    })
}

// The browser imports this type only. No server code is shipped with the UI.
export type Api = ReturnType<typeof api>
